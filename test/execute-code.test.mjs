import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { executeCode } from '../src/code/execute-code.mjs';
import { indexTools } from '../src/tools.mjs';
import { addTool, failingTool } from './helpers/tools.mjs';

const tools = indexTools([addTool, failingTool]);
const run = (code, timeoutMs = 10_000) => executeCode(code, tools, timeoutMs);

// Reaches the child's own globals, the way code that escapes the vm context would.
const escaped = (expression) =>
  run(`finalAnswer(await console.log.constructor(${JSON.stringify(`return ${expression}`)})())`);

const HOST = fileURLToPath(new URL('./helpers/host.mjs', import.meta.url));

/** Start a host process that runs generated code. Returns it and the code's process id. */
async function startHost(hostDoes, codeDoes) {
  const host = spawn(process.execPath, [HOST, hostDoes, codeDoes]);
  const [line] = await once(host.stdout, 'data');
  return { host, pid: Number(line) };
}

async function assertProcessEnds(pid) {
  for (let i = 0; i < 40; i++) {
    try {
      process.kill(pid, 0);
    } catch {
      return;
    }
    await sleep(50);
  }
  process.kill(pid, 'SIGKILL');
  assert.fail(`process ${pid} was still running`);
}

test('captures logs', async () => {
  const { logs } = await run('console.log("a", 1); console.error([2]);');
  assert.deepEqual(logs, ['a 1', '[ 2 ]']);
});

test('calls tools with top-level await', async () => {
  const { answer } = await run('const n = await add({ a: 1, b: 2 }); finalAnswer({ n });');
  assert.deepEqual(answer, { value: { n: 3 } });
});

test('waits for work the code started without awaiting it', async () => {
  const { answer, logs } = await run(`
    async function main() {
      const first = await add({ a: 1, b: 2 });
      console.log(first);
      finalAnswer(await add({ a: first, b: 10 }));
    }
    main();
  `);
  assert.deepEqual(answer, { value: 13 });
  assert.deepEqual(logs, ['3']);
});

test('resolves an un-awaited tool call passed to finalAnswer()', async () => {
  assert.deepEqual((await run('finalAnswer(add({ a: 1, b: 2 }))')).answer, { value: 3 });
});

test('keeps the first answer', async () => {
  assert.deepEqual((await run('finalAnswer(1); finalAnswer(2);')).answer, { value: 1 });
});

test('does not accept an answer from code that failed', async () => {
  const { answer, error } = await run('finalAnswer(1); missing();');
  assert.equal(answer, undefined);
  assert.match(error, /ReferenceError/);
});

test('does not accept an answer that JSON would drop or change', async () => {
  for (const value of [
    '',
    'console.log("hi")',
    '() => 1',
    '0 / 0',
    '1 / 0',
    '1n',
    'new Set([1])',
    'new Map([[1, 2]])',
    'new Error("x")',
    '{ sum: add({ a: 1, b: 2 }) }',
    '[1, 2].map(async (n) => n)',
    '{ average: 0 / 0 }',
    '{ missing: undefined }',
  ]) {
    const { answer, error } = await run(`finalAnswer(${value})`);
    assert.equal(answer, undefined);
    assert.match(error, /finalAnswer\(\) needs a value/);
  }
});

test('does not let top-level code replace its tools or finalAnswer()', async () => {
  for (const code of [
    'async function add() { return 99; }\nfinalAnswer(await add());',
    'const add = () => 99;\nfinalAnswer(add());',
    'function finalAnswer(value) { console.log(value); }\nfinalAnswer(1);',
  ]) {
    const { answer, error } = await run(code);
    assert.equal(answer, undefined);
    assert.match(error, /has already been declared/);
  }
});

test('reports syntax and runtime errors', async () => {
  assert.match((await run('const = 1')).error, /SyntaxError/);
  assert.match((await run('missing()')).error, /ReferenceError: missing is not defined/);
});

test('lets code catch tool errors, and reports the ones it does not', async () => {
  const caught = await run('try { await fail() } catch (e) { finalAnswer(e.message) }');
  assert.deepEqual(caught.answer, { value: 'boom' });
  assert.equal((await run('await fail()')).error, 'Error: boom');
  assert.equal((await run('finalAnswer(fail())')).error, 'Error: boom');
});

test('reports rejections nobody awaited', async () => {
  assert.equal((await run('fail();')).error, 'Error: boom');
  assert.equal((await run('async function main() { await fail(); } main();')).error, 'Error: boom');
});

test('accepts answers that JSON can represent', async () => {
  for (const value of ['', 0, false, null, [], { a: [{ b: 'c' }] }]) {
    assert.deepEqual((await run(`finalAnswer(${JSON.stringify(value)})`)).answer, { value });
  }
});

test('keeps the answer as it was when the code gave it', async () => {
  const { answer } = await run('const list = [1]; finalAnswer(list); list.push(2);');
  assert.deepEqual(answer, { value: [1] });
});

test('runs tool calls at the same time, whichever finishes first', async () => {
  const later = {
    ...addTool,
    name: 'later',
    execute: ({ ms }) => sleep(ms, ms),
  };
  const code = 'finalAnswer(await Promise.all([later({ ms: 200 }), later({ ms: 10 })]))';
  const { answer } = await executeCode(code, indexTools([later]), 10_000);
  assert.deepEqual(answer, { value: [200, 10] });
});

test('reports tool results and errors that are hard to represent', async () => {
  const cases = [
    [() => 1n, /BigInt/],
    [() => Promise.reject('just a string'), /just a string/],
    [() => Promise.reject(Object.create(null)), /null prototype/],
    [() => 'x'.repeat(10_000_001), /result of odd\(\) is longer than/],
  ];
  for (const [execute, expected] of cases) {
    const tools = indexTools([{ ...addTool, name: 'odd', execute }]);
    assert.match((await executeCode('await odd()', tools, 20_000)).error, expected);
  }
});

test('reports a process that dies while a tool is running', async () => {
  const block = {
    ...addTool,
    name: 'block',
    execute() {
      const end = Date.now() + 500;
      while (Date.now() < end);
    },
  };
  const code = 'block(); console.log.constructor("process.exit(3)")();';
  const { error } = await executeCode(code, indexTools([block]), 10_000);
  assert.match(error, /exited early \(3\)/);
});

test('stops a runaway print loop, and keeps what it printed first', async () => {
  const { logs, error } = await run('while (true) console.log("again");');
  assert.equal(logs[0], 'again');
  assert.match(error, /printed more than/);
});

test('leaves no process behind when the host exits', async () => {
  for (const codeDoes of ['wait', 'loop']) {
    const { pid } = await startHost('exit', codeDoes);
    await assertProcessEnds(pid);
  }
});

test('leaves no process behind when the host is killed', async () => {
  for (const signal of ['SIGTERM', 'SIGKILL']) {
    const { host, pid } = await startHost('wait', 'wait');
    host.kill(signal);
    await assertProcessEnds(pid);
  }
});

test('stops endless loops and tools that never return', async () => {
  const hang = { ...addTool, name: 'hang', execute: () => new Promise(() => {}) };
  assert.match((await run('while (true) {}', 300)).error, /timed out after 300ms/);
  const { error } = await executeCode('await hang()', indexTools([hang]), 300);
  assert.match(error, /timed out after 300ms/);
});

test('finishes when the code waits on something that can never happen', async () => {
  assert.deepEqual(await run('console.log(1); await new Promise(() => {});'), { logs: ['1'] });
});

test('caps the JavaScript heap well below what the host process could use', async () => {
  const { error } = await run(`
    const about600MB = [];
    for (let i = 0; i < 75; i++) about600MB.push(new Array(1e6).fill(i));
    finalAnswer(about600MB.length);
  `);
  assert.match(error, /exited early/);
});

test('survives code that exits the process', async () => {
  assert.match((await escaped('process.exit(3)')).error, /exited early \(3\)/);
});

test('ignores unknown messages from code that escapes the context', async () => {
  const { answer } = await escaped('[null, 1, {}].map((message) => process.send(message)).length');
  assert.deepEqual(answer, { value: 3 });
});

test('reports malformed results from code that escapes the context', async () => {
  for (const result of ['undefined', 'null', '{}', '{ logs: [], error: 5 }']) {
    const { error } = await escaped(`process.send({ type: 'done', result: ${result} })`);
    assert.match(error, /malformed result/);
  }
});

test('does not expose ambient Node globals', async () => {
  const { answer } = await run('finalAnswer([typeof process, typeof require, typeof fetch])');
  assert.deepEqual(answer.value, ['undefined', 'undefined', 'undefined']);
  assert.match((await run('await import("node:fs")')).error, /dynamic import/i);
});

test('denies code that escapes the context node:fs, node:sqlite, commands, and env', async () => {
  const builtin = (name) => `process.getBuiltinModule('${name}')`;
  assert.match((await escaped(`${builtin('fs')}.readFileSync('/etc/hosts')`)).error, /restricted/);
  assert.match((await escaped(`${builtin('fs')}.writeFileSync('/tmp/x', '')`)).error, /restricted/);
  assert.match((await escaped(`${builtin('child_process')}.execSync('id')`)).error, /restricted/);
  assert.deepEqual((await escaped(`typeof ${builtin('node:sqlite')}`)).answer, {
    value: 'undefined',
  });

  process.env.SMOL_TEST_SECRET = 'secret';
  const { answer } = await escaped('typeof process.env.SMOL_TEST_SECRET');
  delete process.env.SMOL_TEST_SECRET;
  assert.deepEqual(answer, { value: 'undefined' });
});
