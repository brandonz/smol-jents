# Architecture

How SmolJS works, and why it is built this way. Read the relevant section before changing
the code. For usage, see the [README](../README.md).

## Overview

```
run(task)                     BaseAgent owns the loop
  └─ step(messages)           each agent implements one step
       ├─ callModel()         asks the model, records its reply
       ├─ callTool()          ToolAgent: runs tools in this process
       └─ executeCode()       CodeAgent: runs code in a child process
            └─ callTool()       which calls tools in this process over IPC
```

| File | Responsibility |
| --- | --- |
| `src/agents/base-agent.mjs` | Run loop, `MaxStepsError`, and the shared types |
| `src/agents/chat-agent.mjs` | One model response |
| `src/agents/tool-agent.mjs` | Native tool calling |
| `src/agents/code-agent.mjs` | Code prompt, code block parsing, observations |
| `src/code/execute-code.mjs` | Parent side of code execution: process, timeout, tool calls |
| `src/code/runner.mjs` | Child side of code execution: runs the code |
| `src/models/ollama-model.mjs` | Translates to and from Ollama's `/api/chat` |
| `src/tools.mjs` | Checks, indexes, and calls tools |

## The run loop

`BaseAgent.run(task)` creates a new `messages` array with the system prompt and the task, then
calls `step(messages)` until a step reports that it is done. After `maxSteps` steps, it
throws `MaxStepsError`.

A step appends what happened to `messages` and returns `{ done: false }` or
`{ done: true, output }`. Subclasses use `callModel()` to ask the model, so every model call
goes through one place.

## Contracts

These shapes are the seams between the parts. They are also typed as JSDoc in
`base-agent.mjs` and `tools.mjs`.

**Model:** an object with `generate(messages, { tools })` that resolves to an assistant
message. There is no base class.

**Message:** independent of any provider.

```js
{ role: 'system' | 'user', content }
{ role: 'assistant', content, toolCalls: [{ name, arguments }] }  // toolCalls is optional
{ role: 'tool', toolName, content }
```

**Tool:** `{ name, description, parameters, execute }`. `parameters` is a JSON Schema.
`execute(args)` may be async. For `CodeAgent`, the name must also be a valid JavaScript
identifier.

## How each agent finishes

| Agent | Finishes when |
| --- | --- |
| `ChatAgent` | The model has replied once. |
| `ToolAgent` | The model replies without calling a tool. The reply is the output. |
| `CodeAgent` | A code block calls `finalAnswer(value)` and does not fail. The value is the output. |

## Where errors go

| Error | Goes to |
| --- | --- |
| A tool throws, or the model asks for an unknown tool | The model, as the tool result |
| Generated code throws, hangs, crashes, or is missing | The model, as an observation |
| The agent runs out of steps | The caller, as `MaxStepsError` |
| The model cannot be reached or returns an error | The caller |
| An agent or a tool is set up wrong | The caller, from the constructor |

The rule: if the model can fix it, the model sees it. Otherwise, the caller does.

## Code execution

Each code block runs in a new child process, started by `executeCode()` with:

- **Node's permission model** (`--permission`), which denies file access, child processes,
  workers, and native addons. The only file it may read is `runner.mjs`.
- **No environment variables**, so no API keys.
- **A 256 MB heap limit**, and a timeout that kills the process.
- **A `node:vm` context** that has only JavaScript built-ins, `console`, `finalAnswer`, and the
  tools. There is no ambient `process`, `require`, or `fetch`.

Tools do not run in the child. Each tool is a stub that sends a message to the parent, which
runs the tool and sends the result back. Arguments, results, and the final answer must be
representable as JSON.

### It is not a security boundary

Node's documentation says that [`node:vm`](https://nodejs.org/docs/latest-v24.x/api/vm.html) is
not a security mechanism, and that the
[permission model](https://nodejs.org/docs/latest-v24.x/api/permissions.html) does not protect
against malicious code. The layers limit accidents and raise the cost of an attack. In
particular:

- Code can escape the `vm` context, for example through `console.log.constructor`. The tests do
  this on purpose, to check what the process denies.
- Escaped code can use the **network on Node 24**. Node 26 denies it (`ERR_ACCESS_DENIED`).
- Code can call any tool with any arguments, so a tool is as dangerous as what it lets the model
  do. Tools run in the parent, with its full access.

Do not run code from untrusted input without a real sandbox around it. `Ideas.md` lists options.

### Behavior that models depend on

Each of these exists because a local model got it wrong. Keep them, or re-test with real models.

- **A block is finished when the event loop is empty**, as in Node itself. Models often end with
  an un-awaited `main();`. The runner unrefs the IPC channel, so that only pending tool calls keep
  the process alive, and reports on `beforeExit`.
- **Code cannot redefine its tools or `finalAnswer`.** They are declared as `const` in the scope of
  the code. Otherwise, models write their own version of a tool and answer from invented data.
- **An answer from code that failed does not count**, and neither does an empty answer or `NaN`. They
  would hide a mistake the model could have fixed, such as a forgotten `await`. JSON would also turn
  `NaN` into `null`.
- **Every observation says the task is still open.** Otherwise, small models print the right answer
  and then read the observation as the user disagreeing. It tells them to answer only from the output,
  because after an error they tend to guess.
- **Tools have their own prompt section**, which says they are real and shows how to call each one.
  Otherwise, models write a mock with invented data. The guard against redefining only catches the
  same name, so the prompt still matters.

## Design decisions

- **Runs are stateless.** An agent can be reused, and can serve concurrent runs.
- **Model and tool are plain objects.** There is one model client and no second use for a base
  class. A class can be added when there is shared behavior to put in it.
- **`ToolAgent` has no "final answer" tool.** A reply without tool calls already means that the model
  is done, and works with any tool-calling model.
- **Tool calls in one reply run one after another.** The order is predictable, which matters for tools
  with side effects.
- **A child process per code block, instead of `node:vm` in this process.** `vm` gives generated code
  an easy path to the host process, and its timeout does not cover async code. Starting the process
  takes about 40 ms, which is small next to a model call.
- **Variables do not persist between code blocks.** It keeps execution a single function call, with
  nothing to clean up. The prompt tells the model.

## Known limits

- Responses are not streamed. `fetch` gives up if Ollama takes longer than its default time limit
  to start answering, which is five minutes in Node.
- Tool arguments are not validated against `parameters`.
- Conversations are never shortened, so a long run can outgrow the model's context.
- A run cannot be cancelled.
- Thinking output and token counts from Ollama are dropped.

## Adding things

- **An agent:** extend `BaseAgent`, implement `step()`, override `systemPrompt()` if needed, and export it
  from `src/index.mjs`. Test it with `test/helpers/fake-model.mjs`.
- **A model:** implement `generate()` and translate to and from the message format above, as
  `OllamaModel` does. Test it against a local HTTP server, as `test/ollama-model.test.mjs` does.
