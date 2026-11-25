/** Talks to a local Ollama server through its /api/chat endpoint. */
export class OllamaModel {
  /**
   * @param {object} config
   * @param {string} config.model Ollama model name, e.g. "qwen2.5:7b".
   * @param {string} [config.baseUrl]
   * @param {object} [config.options] Ollama model options, e.g. { temperature: 0 }.
   */
  constructor({ model, baseUrl = 'http://localhost:11434', options }) {
    this.model = model;
    this.baseUrl = baseUrl;
    this.options = options;
  }

  /**
   * @param {import('../agents/base-agent.mjs').Message[]} messages
   * @param {import('../agents/base-agent.mjs').GenerateOptions} [options]
   * @returns {Promise<import('../agents/base-agent.mjs').Message>}
   */
  async generate(messages, { tools } = {}) {
    const response = await this.#post('/api/chat', {
      model: this.model,
      messages: messages.map(toOllamaMessage),
      tools: tools?.map(toOllamaTool),
      options: this.options,
      stream: false,
    });
    if (!response.ok) {
      throw new Error(`Ollama returned ${response.status}: ${await response.text()}`);
    }
    return fromOllamaMessage((await response.json()).message);
  }

  async #post(path, body) {
    try {
      return await fetch(this.baseUrl + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch (cause) {
      throw new Error(`Could not reach Ollama at ${this.baseUrl}. Is it running?`, { cause });
    }
  }
}

function toOllamaMessage({ role, content, toolCalls, toolName }) {
  return {
    role,
    content,
    tool_calls: toolCalls?.map(({ name, arguments: args }) => ({
      function: { name, arguments: args },
    })),
    tool_name: toolName,
  };
}

function toOllamaTool({ name, description, parameters }) {
  return { type: 'function', function: { name, description, parameters } };
}

function fromOllamaMessage({ role, content, tool_calls }) {
  const message = { role, content };
  if (tool_calls?.length) {
    message.toolCalls = tool_calls.map(({ function: call }) => ({
      name: call.name,
      arguments: call.arguments,
    }));
  }
  return message;
}
