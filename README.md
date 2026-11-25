# SmolJS

SmolJS (`smol-jents`) is a small Node library for building and running LLM agents. It is
inspired by Python's [smolagents](https://huggingface.co/docs/smolagents).

It is an early version with a deliberately small scope: four agent classes, one model
client, and no dependencies.

| Class | What it does |
| --- | --- |
| `ChatAgent` | Answers with a single model response. |
| `ToolAgent` | Uses the model's native tool calling, and runs tools until it can answer. |
| `CodeAgent` | Writes and runs JavaScript, which can call your tools, until it can answer. |
| `BaseAgent` | Abstract base class with the run loop. Extend it to write your own agent. |

## Requirements

- Node.js 24 or later
- For `OllamaModel` and the demo: [Ollama](https://ollama.com), running locally

The package is not published to npm. To use it in another project, install it from a
local checkout with `npm install /path/to/smol-jents`.

## Run the demo

```bash
ollama pull qwen2.5:7b
```

```bash
npm run demo
```

The demo runs each agent on a small task and prints the conversation. To use another model,
pass its name: `npm run demo -- llama3.2:3b`.

`ToolAgent` needs a model that supports tools. `CodeAgent` works with any chat model, but
small models often write wrong code. See [Choosing a local model](#choosing-a-local-model).

## Usage

### Chat

```js
import { ChatAgent, OllamaModel } from 'smol-jents';

const model = new OllamaModel({ model: 'qwen2.5:7b' });
const agent = new ChatAgent({ model, instructions: 'Answer in one sentence.' });

const { output, messages } = await agent.run('What is an AI agent?');
```

`output` is the answer. `messages` is the full conversation, including tool calls and
observations. Agents keep no state between runs, so you can reuse one for many tasks.

### Tools

A tool is a plain object. `parameters` is a JSON Schema that tells the model which
arguments to pass. Arguments are not validated against it, so check them in `execute()`.

```js
import { OllamaModel, ToolAgent } from 'smol-jents';

const getTemperature = {
  name: 'get_temperature',
  description: 'Get the current temperature of a city, as a number in degrees Celsius.',
  parameters: {
    type: 'object',
    properties: { city: { type: 'string' } },
    required: ['city'],
  },
  execute: async ({ city }) => (city === 'Paris' ? 14 : 22),
};

const model = new OllamaModel({ model: 'qwen2.5:7b' });
const agent = new ToolAgent({ model, tools: [getTemperature] });

const { output } = await agent.run('Which is warmer, Paris or Tokyo?');
```

If a tool throws, the model receives the error message and can try again.

### Code

`CodeAgent` takes the same tools, but the model calls them as async functions from
JavaScript. One block of code can make many calls and compute with the results.

```js
import { CodeAgent, OllamaModel } from 'smol-jents';

const model = new OllamaModel({ model: 'qwen2.5:7b', options: { temperature: 0 } });
const agent = new CodeAgent({ model });

const { output } = await agent.run('What is the sum of the first 20 prime numbers?');
```

> [!WARNING]
> Generated code runs in a child process with limited permissions and none of your
> environment variables. That limits accidents, but it is **not a security boundary**. Code
> that breaks out of its context can interfere with your process, and on Node 24 it can use
> the network and take your process over. Your tools run in your own process with full
> access. See [Code execution](docs/architecture.md#code-execution).

### Agent options

| Option | Agents | Default | Meaning |
| --- | --- | --- | --- |
| `model` | all | required | Object with a `generate()` method, such as `OllamaModel`. |
| `instructions` | all | `''` | Added to the system prompt. |
| `maxSteps` | all | `10` | How many model calls a run may make. |
| `tools` | `ToolAgent`, `CodeAgent` | required for `ToolAgent` | Tools the agent may use. |
| `timeoutMs` | `CodeAgent` | `30000` | Limit for each code execution, including its tool calls. A tool that is already running is not stopped. |

### Errors

`run()` throws `MaxStepsError` if the agent does not finish in time. Its `messages` property
holds the conversation so far. Model errors, such as Ollama not running, are thrown as is.

### Other models

Any object with this method works as a model:

```js
const model = {
  async generate(messages, { tools } = {}) {
    return { role: 'assistant', content: 'Hello!' };
  },
};
```

The message and tool formats are described in
[docs/architecture.md](docs/architecture.md#contracts).

## Choosing a local model

Results from the demo and from ten known-answer tasks, run once each with Ollama at temperature 0.
The tasks are not part of the repository yet.
The `CodeAgent` prompt was adjusted while looking at these same tasks, so expect worse results on
others. Treat this as a starting point, not a benchmark.

| Model | `ToolAgent` in the demo | `CodeAgent`, known-answer tasks solved |
| --- | --- | --- |
| `qwen2.5:7b` (default) | Works | 10 of 10 |
| `qwen2.5-coder:3b` | Writes tool calls as text, so the run ends early | 9 of 10 |
| `gemma3:4b` | Not supported by the model | 9 of 10 |
| `llama3.2:3b` | Works | 6 of 10 |

Four of the six failures were wrong answers rather than errors, so check the output of small models.

## Development

```bash
npm test
```

Tests do not need Ollama. See [AGENTS.md](AGENTS.md) for the working rules,
[docs/architecture.md](docs/architecture.md) for how the library works, and
[Ideas.md](Ideas.md) for suggestions that have not been approved.
