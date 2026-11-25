import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BaseAgent, MaxStepsError } from '../src/index.mjs';
import { fakeModel } from './helpers/fake-model.mjs';

test('cannot be instantiated directly', () => {
  assert.throws(() => new BaseAgent({ model: fakeModel() }), /abstract/);
});

test('requires a model with generate()', () => {
  class Agent extends BaseAgent {}
  assert.throws(() => new Agent({ model: {} }), /generate\(\)/);
});

test('subclasses must implement step()', async () => {
  class Incomplete extends BaseAgent {}
  const agent = new Incomplete({ model: fakeModel() });
  await assert.rejects(agent.run('hi'), /Incomplete must implement step/);
});

test('runs steps until one is done, starting from the system prompt and task', async () => {
  class Counter extends BaseAgent {
    async step(messages) {
      messages.push({ role: 'assistant', content: String(messages.length) });
      return messages.length < 4 ? { done: false } : { done: true, output: 'finished' };
    }
  }
  const agent = new Counter({ model: fakeModel(), instructions: 'Be brief.' });
  const { output, messages } = await agent.run('go');

  assert.equal(output, 'finished');
  assert.deepEqual(messages, [
    { role: 'system', content: 'Be brief.' },
    { role: 'user', content: 'go' },
    { role: 'assistant', content: '2' },
    { role: 'assistant', content: '3' },
  ]);
});

test('throws MaxStepsError carrying the conversation when it never finishes', async () => {
  class Endless extends BaseAgent {
    async step(messages) {
      messages.push({ role: 'assistant', content: 'still going' });
      return { done: false };
    }
  }
  const error = await new Endless({ model: fakeModel(), maxSteps: 2 }).run('go').catch((e) => e);

  assert.ok(error instanceof MaxStepsError);
  assert.match(error.message, /2 steps/);
  assert.equal(error.messages.length, 3);
});
