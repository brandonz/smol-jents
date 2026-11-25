import { Script } from 'node:vm';
import { executeCode } from '../code/execute-code.mjs';
import { indexTools } from '../tools.mjs';
import { BaseAgent } from './base-agent.mjs';

const CODE_BLOCK = /```([^\n`]*)\n([\s\S]*?)```/g;
const JS_LABEL = /^(js|javascript)$/i;

// Tools become functions in the generated code, next to these names.
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
const RESERVED_NAMES = ['console', 'finalAnswer', 'globalThis'];

// Long output would push the task out of a small model's context.
const MAX_OUTPUT_LENGTH = 2_000;

/**
 * @typedef {import('./base-agent.mjs').AgentOptions} AgentOptions
 * @typedef {import('../tools.mjs').Tool} Tool
 */

/**
 * Solves tasks by having the model write JavaScript, running it, and feeding the
 * output back until the code calls `finalAnswer()`.
 *
 * Generated code runs in a restricted child process, which is not a security
 * boundary against hostile code. See docs/architecture.md.
 */
export class CodeAgent extends BaseAgent {
  /**
   * @param {AgentOptions & { tools?: Tool[], timeoutMs?: number }} options
   *   `timeoutMs` limits each code execution, including its tool calls.
   */
  constructor({ tools = [], timeoutMs = 30_000, ...options }) {
    super(options);
    this.tools = indexTools(tools);
    this.timeoutMs = timeoutMs;
    for (const name of this.tools.keys()) {
      if (!isFunctionName(name)) {
        throw new TypeError(`Tool name "${name}" cannot be used as a function name in code.`);
      }
    }
  }

  systemPrompt() {
    const tools = [...this.tools.values()].map(describeTool);
    const toolSection = tools.length > 0 ? [TOOL_INSTRUCTIONS, ...tools] : [];
    return [CODE_INSTRUCTIONS, ...toolSection, this.instructions].filter(Boolean).join('\n\n');
  }

  async step(messages) {
    const reply = await this.callModel(messages);
    const code = findCode(reply.content);
    if (code === undefined) {
      messages.push(observation('No ```js code block found in your reply.'));
      return { done: false };
    }

    const { logs, error, answer } = await executeCode(code, this.tools, this.timeoutMs);
    if (answer) {
      return { done: true, output: answer.value };
    }

    const output = [logs.join('\n'), error].filter(Boolean).map(truncate).join('\n');
    messages.push(observation(output || 'The code printed nothing.'));
    return { done: false };
  }
}

const CODE_INSTRUCTIONS = `You solve tasks by writing JavaScript, which is executed for you.

Reply with a short thought, then exactly one \`\`\`js code block, then stop. If the code does not call finalAnswer, you receive an observation with everything it printed, and can then write more code.

Example:

Task: What is the product of the even numbers from 2 to 10?
Thought: I will multiply them in a loop.
\`\`\`js
let product = 1;
for (let n = 2; n <= 10; n += 2) product *= n;
finalAnswer(product);
\`\`\`

Rules:
- Call finalAnswer(value) with the answer to end the task. Printing the answer does not end it.
- Use console.log() only for values you need to see before you can answer.
- Each code block runs in a fresh environment. Variables and functions from earlier blocks are gone, so define them again.
- import, require, fetch, and the filesystem are not available.
- finalAnswer already exists. Never define it yourself.`;

const TOOL_INSTRUCTIONS = `Your code can call the functions below. They are already defined and return real data, so call them directly. Never write your own version of them and never make up their results. Always await them.`;

function isFunctionName(name) {
  if (!IDENTIFIER.test(name) || RESERVED_NAMES.includes(name)) {
    return false;
  }
  try {
    new Script(`async () => { const { ${name} } = {}; }`);
    return true;
  } catch {
    return false; // A JavaScript keyword.
  }
}

function findCode(text) {
  const blocks = [...text.matchAll(CODE_BLOCK)].map(([, label, code]) => [label.trim(), code]);
  const block =
    blocks.find(([label]) => JS_LABEL.test(label)) ?? blocks.find(([label]) => label === '');
  return block?.[1];
}

function describeTool({ name, description, parameters }) {
  const args = Object.keys(parameters.properties ?? {}).join(', ');
  return `await ${name}({ ${args} })\n${description}\nArguments: ${JSON.stringify(parameters)}`;
}

function truncate(text) {
  if (text.length <= MAX_OUTPUT_LENGTH) {
    return text;
  }
  return `${text.slice(0, MAX_OUTPUT_LENGTH)}\n... (truncated)`;
}

// Without this, small models print the answer and then take the observation for the
// user disagreeing with it. It points at the output so that they do not guess instead.
const REMINDER =
  'The task is still open. Fix the code if it failed. ' +
  'If the output above contains the answer, call finalAnswer(value) with it.';

function observation(text) {
  return { role: 'user', content: `Observation:\n${text}\n\n${REMINDER}` };
}
