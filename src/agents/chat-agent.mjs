import { BaseAgent } from './base-agent.mjs';

/** Answers with a single model response. */
export class ChatAgent extends BaseAgent {
  async step(messages) {
    const reply = await this.callModel(messages);
    return { done: true, output: reply.content };
  }
}
