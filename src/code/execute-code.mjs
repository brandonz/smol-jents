import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { callTool } from '../tools.mjs';

const RUNNER = fileURLToPath(new URL('./runner.mjs', import.meta.url));

const EXEC_ARGV = [
  '--permission',
  `--allow-fs-read=${RUNNER}`,
  '--no-experimental-sqlite', // The permission model does not cover node:sqlite.
  '--max-old-space-size=256',
];

// Sending encodes the result again, and Node can abort this process on a huge string.
const MAX_RESULT_LENGTH = 10_000_000;

// Code that is stuck in a loop cannot notice that this process is exiting.
const children = new Set();
process.on('exit', () => {
  for (const child of children) {
    child.kill('SIGKILL');
  }
});

/**
 * Run model-written JavaScript in a short-lived child process with limited permissions
 * and no environment variables. Tools run in this process, and the child calls them over
 * IPC.
 *
 * This limits accidents. It is not a security boundary: see docs/architecture.md.
 *
 * @param {string} code
 * @param {Map<string, import('../tools.mjs').Tool>} tools
 * @param {number} timeoutMs
 * @returns {Promise<{ logs: string[], error?: string, answer?: { value: unknown } }>}
 *   `answer` is set if the code called finalAnswer() and did not fail.
 *   Logs are lost if the process times out or crashes.
 */
export function executeCode(code, tools, timeoutMs) {
  return new Promise((resolve, reject) => {
    const child = fork(RUNNER, {
      env: {},
      execArgv: EXEC_ARGV,
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });
    children.add(child);

    const stop = () => {
      clearTimeout(timer);
      children.delete(child);
      child.kill('SIGKILL');
    };
    const finish = (result) => {
      stop();
      resolve(result);
    };
    const fail = (error) => finish({ logs: [], error });
    const timer = setTimeout(() => fail(`Error: code timed out after ${timeoutMs}ms`), timeoutMs);

    // A failed send is not reported here but to its callback, which ignores it: it means
    // that the child is gone, and 'exit' reports that.
    const send = (message) => child.send(message, () => {});

    child.on('error', (error) => {
      stop();
      reject(error);
    });
    child.on('exit', (exitCode, signal) =>
      fail(`Error: code process exited early (${signal ?? exitCode})`),
    );
    child.on('message', async (message) => {
      try {
        if (message?.type === 'done') {
          assertResult(message.result);
          finish(message.result);
        }
        if (message?.type === 'tool') {
          send({ type: 'toolResult', ...(await runTool(tools, message)) });
        }
      } catch (error) {
        fail(String(error));
      }
    });

    send({ type: 'run', code, toolNames: [...tools.keys()] });
  });
}

// Code that escapes its context can send anything.
function assertResult(result) {
  const isValid =
    Array.isArray(result?.logs) &&
    (result.error === undefined || typeof result.error === 'string');
  if (!isValid) {
    throw new TypeError('code process sent a malformed result');
  }
}

// Results travel as JSON text so that a value JSON cannot represent fails here, where
// the code can be told about it, rather than when it is sent.
async function runTool(tools, { id, name, args }) {
  try {
    const json = JSON.stringify(await callTool(tools, name, args));
    if (json?.length > MAX_RESULT_LENGTH) {
      throw new Error(`The result of ${name}() is longer than ${MAX_RESULT_LENGTH} characters.`);
    }
    return { id, json };
  } catch (error) {
    return { id, error: error.message };
  }
}
