import { format } from 'node:util';

/**
 * @typedef {object} Tool
 * @property {string} name Unique name the model uses to call the tool.
 * @property {string} description What the tool does and what it returns, written for the model.
 * @property {object} parameters JSON Schema (type "object") describing the arguments.
 * @property {(args: object) => unknown} execute Runs the tool. May be async.
 */

/**
 * Index tools by name, failing early on definitions an agent could not use.
 *
 * @param {Tool[]} tools
 * @returns {Map<string, Tool>}
 */
export function indexTools(tools) {
  const byName = new Map();
  for (const tool of tools) {
    const { name, description, parameters, execute } = tool;
    if (!name || !description || !parameters || typeof execute !== 'function') {
      throw new TypeError(
        `Tool "${name}" needs a name, description, parameters, and an execute() function.`,
      );
    }
    if (byName.has(name)) {
      throw new TypeError(`Duplicate tool name "${name}".`);
    }
    byName.set(name, tool);
  }
  return byName;
}

/**
 * Run a tool the model asked for. Rejects with an Error if the tool is unknown or throws.
 *
 * @param {Map<string, Tool>} tools
 * @param {string} name
 * @param {object} args
 */
export async function callTool(tools, name, args) {
  const tool = tools.get(name);
  if (!tool) {
    throw new Error(`Unknown tool "${name}". Available tools: ${[...tools.keys()].join(', ')}.`);
  }
  try {
    return await tool.execute(args);
  } catch (error) {
    // Tools can throw anything, but callers report a message.
    throw error instanceof Error ? error : new Error(format(error));
  }
}
