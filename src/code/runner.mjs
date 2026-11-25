// Child-process side of executeCode(). Receives one 'run' message and replies with one
// 'done' message. In between, it exchanges 'tool' and 'toolResult' messages for calls.
import { format } from 'node:util';
import vm from 'node:vm';

const logs = [];
const pendingCalls = new Map();
let nextCallId = 0;
let answer;

function log(...values) {
  logs.push(format(...values));
}

async function finalAnswer(value) {
  // Generated code often passes a tool call that it did not await.
  const resolved = await value;
  // JSON drops undefined and functions, and turns NaN and Infinity into null. These
  // are mistakes that the code should be told about, such as a forgotten await.
  const lost = typeof resolved === 'number' && !Number.isFinite(resolved);
  if (lost || JSON.stringify(resolved) === undefined) {
    throw new TypeError(`finalAnswer() needs a value that JSON can represent, not ${resolved}.`);
  }
  answer ??= { value: resolved };
}

function callTool(name, args) {
  return new Promise((resolve, reject) => {
    const id = nextCallId++;
    process.send({ type: 'tool', id, name, args });
    pendingCalls.set(id, { resolve, reject });
    process.channel.ref();
  });
}

function settleToolCall({ id, error, json }) {
  const { resolve, reject } = pendingCalls.get(id);
  pendingCalls.delete(id);
  if (pendingCalls.size === 0) {
    process.channel.unref();
  }
  if (error !== undefined) {
    reject(new Error(error));
  } else {
    resolve(json === undefined ? undefined : JSON.parse(json));
  }
}

async function runCode({ code, toolNames }) {
  const context = { console: { log, info: log, warn: log, error: log }, finalAnswer };
  for (const name of toolNames) context[name] = (args = {}) => callTool(name, args);

  // The async wrapper gives the code top-level await. Declaring the names as constants
  // makes it an error for code to replace them. Models do that, and then answer from
  // made-up data instead of the real tool.
  const names = Object.keys(context).join(', ');
  await vm.runInNewContext(
    `(async () => {\nconst { ${names} } = globalThis;\n${code}\n})()`,
    context,
  );
}

process.on('message', (message) => {
  if (message.type === 'toolResult') {
    return settleToolCall(message);
  }
  // From here on, only pending tool calls keep the process alive.
  process.channel.unref();
  runCode(message);
});

// The code threw, or left a rejection unhandled. Any answer it gave is not trusted.
process.on('uncaughtException', (error) => {
  process.send({ type: 'done', result: { logs, error: String(error) } });
});

// The code has nothing left to do. Unlike awaiting runCode(), this also covers work the
// code started without awaiting it, such as a final `main();`.
process.once('beforeExit', () => {
  process.channel.ref(); // Stay alive until the parent has the result and kills us.
  process.send({ type: 'done', result: { logs, answer } });
});
