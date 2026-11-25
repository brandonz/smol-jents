import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { callTool } from '../tools.mjs';

const RUNNER = fileURLToPath(new URL('./runner.mjs', import.meta.url));

/**
 * Run model-written JavaScript in a short-lived child process. The child has no
 * environment variables and runs under Node's permission model, so it cannot touch
 * the filesystem, spawn processes, or load addons. Tools run in this process, and
 * the child calls them over IPC.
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
      execArgv: ['--permission', `--allow-fs-read=${RUNNER}`, '--max-old-space-size=256'],
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });

    const finish = (result) => {
      clearTimeout(timer);
      child.kill('SIGKILL');
      resolve(result);
    };
    const fail = (error) => finish({ logs: [], error });
    const timer = setTimeout(() => fail(`Error: code timed out after ${timeoutMs}ms`), timeoutMs);

    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('exit', (exitCode, signal) =>
      fail(`Error: code process exited early (${signal ?? exitCode})`),
    );
    child.on('message', async (message) => {
      if (message?.type === 'done') {
        finish(message.result);
      }
      if (message?.type === 'tool') {
        const result = await runTool(tools, message);
        if (child.connected) {
          child.send({ type: 'toolResult', ...result });
        }
      }
    });

    child.send({ type: 'run', code, toolNames: [...tools.keys()] });
  });
}

// Results travel as JSON text so that a value JSON cannot represent fails here, where
// the code can be told about it, rather than inside child.send().
async function runTool(tools, { id, name, args }) {
  try {
    return { id, json: JSON.stringify(await callTool(tools, name, args)) };
  } catch (error) {
    return { id, error: String(error?.message ?? error) };
  }
}
