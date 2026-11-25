import assert from 'node:assert/strict';
import { test } from 'node:test';
import { executeCode } from '../src/code/execute-code.mjs';
import { indexTools } from '../src/tools.mjs';
import { addTool, failingTool } from './helpers/tools.mjs';

const tools = indexTools([addTool, failingTool]);
const run = (code, timeoutMs = 10_000) => executeCode(code, tools, timeoutMs);

// Reaches the child's own globals, the way code that escapes the vm context would.
const escaped = (expression) =>
  run(`finalAnswer(await console.log.constructor(${JSON.stringify(`return ${expression}`)})())`);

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

test('does not accept an answer that JSON would drop or turn into null', async () => {
  for (const value of ['', 'console.log("hi")', '() => 1', '0 / 0', '1 / 0']) {
    const { answer, error } = await run(`finalAnswer(${value})`);
    assert.equal(answer, undefined);
    assert.match(error, /finalAnswer\(\) needs a value/);
  }
});

test('does not let code replace its tools or finalAnswer()', async () => {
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

test('reports an answer that cannot be serialized', async () => {
  assert.match((await run('finalAnswer(1n)')).error, /BigInt/);
});

test('reports a tool result that cannot be serialized, and non-Error throws', async () => {
  const oddTools = indexTools([
    { ...addTool, name: 'bigint', execute: () => 1n },
    { ...addTool, name: 'thrower', execute: () => Promise.reject('just a string') },
  ]);
  assert.match((await executeCode('await bigint()', oddTools, 10_000)).error, /BigInt/);
  assert.match((await executeCode('await thrower()', oddTools, 10_000)).error, /just a string/);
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

test('caps memory well below what the host process could use', async () => {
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

test('ignores malformed messages from code that escapes the context', async () => {
  const { answer } = await escaped('[null, 1, {}].map((message) => process.send(message)).length');
  assert.deepEqual(answer, { value: 3 });
});

test('does not expose ambient Node globals', async () => {
  const { answer } = await run('finalAnswer([typeof process, typeof require, typeof fetch])');
  assert.deepEqual(answer.value, ['undefined', 'undefined', 'undefined']);
  assert.match((await run('await import("node:fs")')).error, /dynamic import/i);
});

test('denies files, processes, and secrets even to code that escapes the context', async () => {
  const builtin = (name) => `process.getBuiltinModule('${name}')`;
  assert.match((await escaped(`${builtin('fs')}.readFileSync('/etc/hosts')`)).error, /restricted/);
  assert.match((await escaped(`${builtin('fs')}.writeFileSync('/tmp/x', '')`)).error, /restricted/);
  assert.match((await escaped(`${builtin('child_process')}.execSync('id')`)).error, /restricted/);

  process.env.SMOL_TEST_SECRET = 'secret';
  const { answer } = await escaped('typeof process.env.SMOL_TEST_SECRET');
  delete process.env.SMOL_TEST_SECRET;
  assert.deepEqual(answer, { value: 'undefined' });
});
