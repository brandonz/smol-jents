import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';
import { OllamaModel } from '../src/index.mjs';
import { addTool } from './helpers/tools.mjs';

/** Serve one canned response and return the base URL plus the request it received. */
async function fakeOllama(t, status, body) {
  const received = {};
  const server = createServer(async (request, response) => {
    received.url = request.url;
    received.body = JSON.parse((await request.toArray()).join(''));
    response.writeHead(status).end(JSON.stringify(body));
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  return { baseUrl: `http://127.0.0.1:${server.address().port}`, received };
}

test('sends messages, tools, and options in the Ollama format', async (t) => {
  const message = { role: 'assistant', content: 'ok' };
  const { baseUrl, received } = await fakeOllama(t, 200, { message });
  const model = new OllamaModel({ model: 'm', baseUrl, options: { temperature: 0 } });

  const reply = await model.generate(
    [
      { role: 'user', content: 'add' },
      { role: 'assistant', content: '', toolCalls: [{ name: 'add', arguments: { a: 1, b: 2 } }] },
      { role: 'tool', toolName: 'add', content: '3' },
    ],
    { tools: [addTool] },
  );

  assert.deepEqual(reply, message);
  assert.equal(received.url, '/api/chat');
  assert.deepEqual(received.body, {
    model: 'm',
    messages: [
      { role: 'user', content: 'add' },
      {
        role: 'assistant',
        content: '',
        tool_calls: [{ function: { name: 'add', arguments: { a: 1, b: 2 } } }],
      },
      { role: 'tool', content: '3', tool_name: 'add' },
    ],
    tools: [
      {
        type: 'function',
        function: {
          name: 'add',
          description: addTool.description,
          parameters: addTool.parameters,
        },
      },
    ],
    options: { temperature: 0 },
    stream: false,
  });
});

test('returns tool calls in the library format', async (t) => {
  const { baseUrl } = await fakeOllama(t, 200, {
    message: {
      role: 'assistant',
      content: '',
      tool_calls: [{ id: 'x', function: { index: 0, name: 'add', arguments: { a: 1, b: 2 } } }],
    },
  });

  assert.deepEqual(await new OllamaModel({ model: 'm', baseUrl }).generate([]), {
    role: 'assistant',
    content: '',
    toolCalls: [{ name: 'add', arguments: { a: 1, b: 2 } }],
  });
});

test('reports Ollama errors', async (t) => {
  const { baseUrl } = await fakeOllama(t, 404, { error: "model 'm' not found" });
  await assert.rejects(
    new OllamaModel({ model: 'm', baseUrl }).generate([]),
    /Ollama returned 404: .*model 'm' not found/,
  );
});

test('explains when Ollama cannot be reached', async () => {
  await assert.rejects(
    new OllamaModel({ model: 'm', baseUrl: 'http://127.0.0.1:1' }).generate([]),
    /Could not reach Ollama at http:\/\/127\.0\.0\.1:1/,
  );
});
