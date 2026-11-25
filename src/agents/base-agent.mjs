/**
 * @typedef {{ name: string, arguments: object }} ToolCall
 *
 * @typedef {object} Message
 * @property {'system' | 'user' | 'assistant' | 'tool'} role
 * @property {string} content
 * @property {ToolCall[]} [toolCalls] On assistant messages that call tools.
 * @property {string} [toolName] On tool messages: the tool that produced the content.
 *
 * @typedef {object} Model
 * @property {(messages: Message[], options?: GenerateOptions) => Promise<Message>} generate
 *
 * @typedef {{ tools?: import('../tools.mjs').Tool[] }} GenerateOptions
 *
 * @typedef {object} AgentOptions
 * @property {Model} model
 * @property {string} [instructions] Added to the system prompt.
 * @property {number} [maxSteps] How many model calls a run may make.
 *
 * @typedef {{ done: false } | { done: true, output: unknown }} StepResult
 *
 * @typedef {{ output: unknown, messages: Message[] }} RunResult
 */

/** Thrown by `run()` when an agent does not finish within `maxSteps`. */
export class MaxStepsError extends Error {
  /**
   * @param {number} maxSteps
   * @param {Message[]} messages The conversation up to the point the run stopped.
   */
  constructor(maxSteps, messages) {
    super(`Agent did not finish within ${maxSteps} steps.`);
    this.name = 'MaxStepsError';
    this.messages = messages;
  }
}

/**
 * Abstract base for all agents. Owns the run loop; subclasses implement `step()`.
 *
 * Agents keep no state between runs, so one instance can be reused and can serve
 * concurrent runs.
 *
 * @abstract
 */
export class BaseAgent {
  /**
   * @param {AgentOptions} options
   */
  constructor({ model, instructions = '', maxSteps = 10 }) {
    if (new.target === BaseAgent) {
      throw new TypeError('BaseAgent is abstract. Extend it and implement step().');
    }
    if (typeof model?.generate !== 'function') {
      throw new TypeError('An agent needs a model with a generate() method.');
    }
    this.model = model;
    this.instructions = instructions;
    this.maxSteps = maxSteps;
  }

  /** Subclasses override this to add to the instructions. */
  systemPrompt() {
    return this.instructions;
  }

  /**
   * Advance the run by one step, appending to `messages`.
   *
   * @abstract
   * @param {Message[]} _messages
   * @returns {Promise<StepResult>}
   */
  async step(_messages) {
    throw new Error(`${this.constructor.name} must implement step().`);
  }

  /**
   * Run the agent on a task until it finishes or reaches `maxSteps`.
   *
   * @param {string} task
   * @returns {Promise<RunResult>}
   */
  async run(task) {
    /** @type {Message[]} */
    const messages = [];
    const system = this.systemPrompt();
    if (system) {
      messages.push({ role: 'system', content: system });
    }
    messages.push({ role: 'user', content: task });

    for (let i = 0; i < this.maxSteps; i++) {
      const result = await this.step(messages);
      if (result.done) {
        return { output: result.output, messages };
      }
    }
    throw new MaxStepsError(this.maxSteps, messages);
  }

  /**
   * Ask the model for the next message and record it.
   *
   * @param {Message[]} messages
   * @param {GenerateOptions} [options]
   */
  async callModel(messages, options) {
    const reply = await this.model.generate(messages, options);
    messages.push(reply);
    return reply;
  }
}
