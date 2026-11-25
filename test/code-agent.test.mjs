import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CodeAgent } from '../src/index.mjs';
import { fakeModel } from './helpers/fake-model.mjs';
import { addTool } from './helpers/tools.mjs';

const js = (code) => `Thought.\n\`\`\`js\n${code}\n\`\`\``;

/** Reply with `reply`, then finish. Returns the observation the model saw in between. */
async function observationFor(reply) {
  const model = fakeModel(reply, js('finalAnswer(0)'));
  await new CodeAgent({ model }).run('go');
  return model.calls[1].messages.at(-1);
}

test('runs code that uses tools and finishes with finalAnswer()', async () => {
  const model = fakeModel(js('finalAnswer(await add({ a: 2, b: 3 }));'));
  const { output } = await new CodeAgent({ model, tools: [addTool] }).run('Add 2 and 3');
  assert.equal(output, 5);
});

test('describes the tools and adds instructions to the system prompt', () => {
  const prompt = new CodeAgent({
    model: fakeModel(),
    tools: [addTool],
    instructions: 'Be brief.',
  }).systemPrompt();

  assert.match(prompt, /await add\({ a, b }\)\nAdd two numbers\./);
  assert.match(prompt, /Be brief\.$/);
});

test('leaves out the tool section when there are no tools', () => {
  const prompt = new CodeAgent({ model: fakeModel() }).systemPrompt();
  assert.doesNotMatch(prompt, /functions below/);
});

test('feeds printed output and errors back to the model, which still has to answer', async () => {
  const { role, content } = await observationFor(js('console.log("hi", { a: 1 }); missing();'));
  assert.equal(role, 'user');
  assert.match(content, /^Observation:\nhi { a: 1 }\nReferenceError: missing is not defined\n/);
  assert.match(content, /call finalAnswer\(value\)/);
});

test('asks for code when the reply has none', async () => {
  assert.match((await observationFor('The answer is 4.')).content, /No ```js code block/);
});

test('says so when the code prints nothing', async () => {
  assert.match((await observationFor(js('1 + 1;'))).content, /printed nothing/);
});

test('truncates long output', async () => {
  const { content } = await observationFor(js('console.log("x".repeat(50_000))'));
  assert.ok(content.length < 11_000);
  assert.match(content, /output truncated/);
});

test('accepts unlabeled and javascript-labeled code blocks', async () => {
  for (const label of ['', 'javascript']) {
    const model = fakeModel(`\`\`\`${label}\nfinalAnswer("ok")\n\`\`\``);
    assert.equal((await new CodeAgent({ model }).run('go')).output, 'ok');
  }
});

test('rejects tool names that cannot be functions in code', () => {
  for (const name of ['get-weather', 'console', 'finalAnswer']) {
    assert.throws(
      () => new CodeAgent({ model: fakeModel(), tools: [{ ...addTool, name }] }),
      /cannot be used as a function name/,
    );
  }
});
