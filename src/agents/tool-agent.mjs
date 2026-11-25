import { callTool, indexTools } from '../tools.mjs';
import { BaseAgent } from './base-agent.mjs';

/**
 * @typedef {import('./base-agent.mjs').AgentOptions} AgentOptions
 * @typedef {import('../tools.mjs').Tool} Tool
 */

/**
 * Uses the model's native tool calling. Runs the requested tools and feeds the
 * results back until the model replies without calling a tool.
 */
export class ToolAgent extends BaseAgent {
  /**
   * @param {AgentOptions & { tools: Tool[] }} options
   */
  constructor({ tools, ...options }) {
    super(options);
    this.tools = indexTools(tools);
  }

  async step(messages) {
    const reply = await this.callModel(messages, { tools: [...this.tools.values()] });
    if (!reply.toolCalls?.length) {
      return { done: true, output: reply.content };
    }

    for (const call of reply.toolCalls) {
      messages.push({ role: 'tool', toolName: call.name, content: await this.#runToolCall(call) });
    }
    return { done: false };
  }

  // Errors go back to the model as the tool result so it can correct itself.
  async #runToolCall(call) {
    try {
      const result = await callTool(this.tools, call.name, call.arguments);
      return typeof result === 'string' ? result : (JSON.stringify(result) ?? 'undefined');
    } catch (error) {
      return String(error);
    }
  }
}
