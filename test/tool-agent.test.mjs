import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ToolAgent } from '../src/index.mjs';
import { fakeModel } from './helpers/fake-model.mjs';
import { addTool, failingTool } from './helpers/tools.mjs';

const callsTools = (...toolCalls) => ({ role: 'assistant', content: '', toolCalls });

/** Run one tool call and return the tool message the model saw next. */
async function toolMessageFor(toolCall, tools) {
  const model = fakeModel(callsTools(toolCall), 'done');
  await new ToolAgent({ model, tools }).run('go');
  return model.calls[1].messages.at(-1);
}

test('offers its tools, runs the calls, and answers with the final reply', async () => {
  const model = fakeModel(
    callsTools(
      { name: 'add', arguments: { a: 1, b: 2 } },
      { name: 'add', arguments: { a: 3, b: 4 } },
    ),
    'The sums are 3 and 7.',
  );
  const { output, messages } = await new ToolAgent({ model, tools: [addTool] }).run('Add things');

  assert.equal(output, 'The sums are 3 and 7.');
  assert.deepEqual(model.calls[0].options.tools, [addTool]);
  assert.deepEqual(messages.slice(2, 4), [
    { role: 'tool', toolName: 'add', content: '3' },
    { role: 'tool', toolName: 'add', content: '7' },
  ]);
});

test('reports tool errors to the model', async () => {
  const message = await toolMessageFor({ name: 'fail', arguments: {} }, [failingTool]);
  assert.equal(message.content, 'Error: boom');
});

test('reports anything a tool throws', async () => {
  for (const [thrown, content] of [
    ['just a string', 'Error: just a string'],
    [Object.create(null), 'Error: [Object: null prototype] {}'],
  ]) {
    const tool = { ...addTool, execute: () => Promise.reject(thrown) };
    const message = await toolMessageFor({ name: 'add', arguments: {} }, [tool]);
    assert.equal(message.content, content);
  }
});

test('reports unknown tools to the model', async () => {
  const message = await toolMessageFor({ name: 'nope', arguments: {} }, [addTool]);
  assert.match(message.content, /Unknown tool "nope". Available tools: add/);
});

test('passes string results through, serializes others, and handles undefined', async () => {
  const cases = [['text', 'text'], [{ a: 1 }, '{"a":1}'], [undefined, 'undefined']];
  for (const [result, content] of cases) {
    const tool = { ...addTool, execute: () => result };
    const message = await toolMessageFor({ name: 'add', arguments: {} }, [tool]);
    assert.equal(message.content, content);
  }
});

test('rejects duplicate and incomplete tools', () => {
  const model = fakeModel();
  const create = (...tools) => new ToolAgent({ model, tools });
  assert.throws(() => create(addTool, addTool), /Duplicate tool name "add"/);
  assert.throws(() => create({ name: 'x' }), /"x" needs a name, description/);
});
