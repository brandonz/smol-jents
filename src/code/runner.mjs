// Child-process side of executeCode(). Receives one 'run' message and replies with one
// 'done' message. In between, it exchanges 'tool' and 'toolResult' messages for calls.
import { format, inspect, types } from 'node:util';
import vm from 'node:vm';

// Stops a runaway print loop before it uses up the memory and loses its output.
const MAX_LOG_LENGTH = 100_000;

// JSON silently drops or changes other kinds of values, such as a Set, or the promise of
// a call that was not awaited.
const JSON_TYPES = ['Array', 'Boolean', 'Null', 'Number', 'Object', 'String'];

const logs = [];
let logLength = 0;
const pendingCalls = new Map();
let nextCallId = 0;
let answer;

function log(...values) {
  const text = format(...values);
  logLength += text.length + 1;
  if (logLength > MAX_LOG_LENGTH) {
    throw new Error(`The code printed more than ${MAX_LOG_LENGTH} characters.`);
  }
  logs.push(text);
}

function assertJson(key, value) {
  const type = Object.prototype.toString.call(value).slice('[object '.length, -1);
  const isLostNumber = typeof value === 'number' && !Number.isFinite(value);
  if (!JSON_TYPES.includes(type) || isLostNumber) {
    const where = key === '' ? '' : ` at "${key}"`;
    throw new TypeError(
      `finalAnswer() needs a value that JSON can represent, not ${inspect(value)}${where}.`,
    );
  }
  return value;
}

function finalAnswer(value) {
  // Generated code often passes a tool call that it did not await.
  if (types.isPromise(value)) {
    return value.then(finalAnswer);
  }
  // Copied now, so that the code cannot change the answer after giving it.
  const copy = JSON.parse(JSON.stringify(value, assertJson));
  answer ??= { value: copy };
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
  // makes it an error for top-level code to replace them. Models do that, and then answer
  // from made-up data instead of the real tool.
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

// The host is gone, so there is nobody left to send a result to.
process.on('disconnect', () => process.exit(1));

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
