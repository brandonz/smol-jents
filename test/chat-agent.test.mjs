import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ChatAgent } from '../src/index.mjs';
import { fakeModel } from './helpers/fake-model.mjs';

test('returns the model response', async () => {
  const model = fakeModel('Hello!');
  const { output, messages } = await new ChatAgent({ model }).run('Hi');

  assert.equal(output, 'Hello!');
  assert.deepEqual(messages, [
    { role: 'user', content: 'Hi' },
    { role: 'assistant', content: 'Hello!' },
  ]);
});

test('keeps no state between runs', async () => {
  const model = fakeModel('one', 'two');
  const agent = new ChatAgent({ model });
  await agent.run('first');
  await agent.run('second');

  assert.deepEqual(model.calls[1].messages, [{ role: 'user', content: 'second' }]);
});

test('lets model errors reach the caller', async () => {
  const model = { generate: async () => Promise.reject(new Error('model down')) };
  await assert.rejects(new ChatAgent({ model }).run('Hi'), /model down/);
});
