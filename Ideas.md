# Ideas

> [!IMPORTANT]
> **Nothing here is approved.** These are suggestions to discuss, not a backlog. Do not implement
> any of them unless the user asks for that specific idea.

Each idea says what it is, why it might be worth it, and where it was seen. Features of other
libraries were read from their documentation in November 2026 and were not tried out.

Lifecycle events and hooks or plugins were named as a direction in the project brief. Their design
is still open.

## Lifecycle events and hooks

- **Lifecycle events.** Emit events such as run start, step start, model call, tool call, and run
  end, so callers can log or display progress. The demo can only print after a run has finished.
  `run()`, `step()`, and `callModel()` are the natural places.
  Seen in: [OpenAI Agents JS][oai-lifecycle] (`agent_start`, `agent_end`, `agent_handoff`,
  `agent_tool_start`, `agent_tool_end`), [smolagents][sm-agents] (`step_callbacks`).
- **Hooks that can change or block.** Unlike events, these return a decision: rewrite the prompt,
  edit tool arguments, or block a call. Worth deciding early whether one mechanism covers both, and
  what happens when a hook throws.
  Seen in: [OpenRouter Agent SDK][or-hooks], where `PreToolUse` can rewrite or block and `PostToolUse` only
  observes; a failing handler is logged and skipped by default.
- **Plugins.** A bundle of hooks, tools, and instructions that can be added to an agent in one line.
  Seen in: [Mastra][mastra-proc] (input and output processors), [OpenRouter Agent SDK][or-hooks]
  (`HooksManager`).
- **Callbacks per kind of step.** Register a callback only for certain steps, instead of filtering in
  every callback. Seen in: [smolagents][sm-agents] (`step_callbacks` accepts a map by step type).
- **Change settings per step.** Choose the model, tools, or messages before each step, for example a
  cheaper model for simple steps. Seen in: [Vercel AI SDK][ai-loop] (`prepareStep`).

## Running agents

- **Streaming.** Yield text, tool calls, and steps as they happen. Also removes the five-minute limit on slow
  local models (see "Known limits" in `docs/architecture.md`).
  Seen in: [smolagents][sm-agents] (`run(stream=True)`), [Tiny Agents][tiny] (async generators).
- **Cancellation.** Accept an `AbortSignal` in `run()`, and pass it to the model, tools, and code process.
  Seen in: [Tiny Agents][tiny] (`abortSignal`), [smolagents][sm-agents] (`interrupt`).
- **Custom stop conditions.** Stop on a condition other than `maxSteps`, such as a budget or a certain
  tool call. Seen in: [Vercel AI SDK][ai-loop] (`stopWhen`).
- **Answer when out of steps.** Make one last model call for a best-effort answer instead of throwing.
- **Final answer checks.** Validate the answer and send the model back to work if it fails.
  Seen in: [smolagents][sm-agents] (`final_answer_checks`).
- **Planning steps.** Let the agent write or revise a plan every few steps.
  Seen in: [smolagents][sm-agents] (`planning_interval`).
- **Retry on transient model errors.**
  Seen in: [Mastra][mastra-proc] (`StreamErrorRetryProcessor`).

## Memory and conversations

- **Continue a conversation.** Pass earlier messages to `run()`, so a follow-up can refer to them.
  Seen in: [smolagents][sm-agents] (`run(reset=False)`).
- **Structured steps.** Record typed steps (task, action, plan) with timing and errors, next to the flat list of
  messages. Seen in: [smolagents][sm-memory].
- **Shorten long conversations.** Summarize or drop old messages before they outgrow the context.
  Seen in: [Mastra][mastra-proc] (`TokenLimiter`).
- **Replay.** Print or re-run a finished run step by step. Seen in: [smolagents][sm-agents] (`replay`).

## Tools

- **Validate arguments.** Check arguments against `parameters`, and tell the model what is wrong. Catches a
  common mistake in generated code: `get_price("apple")` instead of `get_price({ item: "apple" })`.
- **Describe results.** Let a tool declare what it returns, so `CodeAgent` can use the result without
  printing it first. Seen in: [smolagents][sm-tools] (`output_type`, `output_schema`).
- **MCP tools.** Use tools from Model Context Protocol servers.
  Seen in: [smolagents][sm-tools] (`MCPClient`, `ToolCollection.from_mcp`), [Tiny Agents][tiny].
- **Parallel tool calls.** Opt in for tools without side effects.
  Seen in: [smolagents][sm-agents] (`max_tool_threads`).
- **Built-in tools.** A small set, such as web search or reading a page.
  Seen in: [smolagents][sm-agents] (`add_base_tools`).
- **Tools that end the run.** For example "task complete" or "ask the user".
  Seen in: [Tiny Agents][tiny] (`task_complete`, `ask_question`).
- **One-time setup.** Run expensive setup on first use. Seen in: [smolagents][sm-tools] (`Tool.setup`).

## Code execution

- **A stronger sandbox.** Options, from lightest to heaviest. A pluggable executor would let users choose.
  - [quickjs-emscripten][quickjs]: JavaScript engine in WebAssembly, with memory limits and interrupts. Not
    independently audited, and below version 1.0.
  - [isolated-vm][ivm]: a separate V8 isolate. Needs a native build and `--no-node-snapshot`, and is in
    maintenance mode.
  - Containers or a hosted sandbox. Seen in: [smolagents][sm-secure] (Docker, E2B, Modal, Blaxel).
- **Require Node 26.** Its permission model also denies network access, which stops escaped code from
  taking over the host through its inspector. It can still kill the host. Verified with this library on
  24.20 and 26.3.
- **End the child with a killed host.** Code in an endless loop outlives a host that is killed by a signal. The
  `timeout` option of `node:vm` would cover loops before the first `await`.
- **Persistent variables.** Keep variables between code blocks, so the model need not repeat work.
- **Allow chosen packages.** Seen in: [smolagents][sm-agents] (`additional_authorized_imports`).
- **Structured output for code.** Ask for `{ thought, code }` as JSON instead of parsing a code block. May
  help small models that forget the code block.
  Seen in: [smolagents][sm-agents] (`use_structured_outputs_internally`), [Ollama][ol-format] (`format`).
- **Configurable code markers.** Seen in: [smolagents][sm-agents] (`code_block_tags`).
- **Configurable limits.** Memory and output length are fixed today.

## Models

- **OpenAI-compatible client.** One client for many providers and local servers.
  Seen in: [smolagents][sm-models] (`OpenAIModel` with `api_base`).
- **Structured answers.** Return an object that matches a JSON Schema.
  Seen in: [Ollama][ol-format] (`format`), [Mastra][mastra].
- **Thinking models.** Keep Ollama's `thinking` and send it back during tool calls, as
  [its documentation][ol-tools] describes. It is dropped today.
- **Token counts and timing.** Return what Ollama already reports, such as `prompt_eval_count` and `eval_count`.
  Seen in: [Ollama][ol-chat].
- **Rate limits.** Seen in: [smolagents][sm-models] (`requests_per_minute`).
- **Images.** Seen in: [smolagents][sm-agents] (`run(images=...)`), [Ollama][ol-chat] (`images`).

## Multiple agents

- **Agents as tools.** Give an agent a name and description, so another agent can call it.
  Seen in: [smolagents][sm-agents] (`managed_agents`), [OpenAI Agents JS][oai-hitl] (`agent.asTool()`).
- **Handoffs.** Pass the conversation to another agent for good. Seen in: [OpenAI Agents JS][oai-lifecycle]
  (`agent_handoff`).
- **Manage running agents.** Start, list, and stop several runs. The brief says the library should "manage and
  invoke" agents, and it only invokes them today.

## Safety and control

- **Approve tool calls.** Pause a run until a person approves a call, then resume from saved state.
  Seen in: [OpenAI Agents JS][oai-hitl] (`needsApproval`, `interruptions`).
- **Guardrails.** Check input, output, or tool calls, and stop the run if a check fails.
  Seen in: [OpenAI Agents JS][oai-guard] (input, output, and tool guardrails with tripwires),
  [Mastra][mastra-proc] (`abort`).

## Observability

- **OpenTelemetry traces.** Seen in: [smolagents][sm-inspect], with Phoenix, MLflow, and Langfuse as backends.
- **Readable run logs.** An optional logger, instead of every caller writing its own, as the demo does.

## Project

- **Prompt evaluation script.** A repeatable set of known-answer tasks for several local models. The tests use a
  fake model, so nothing catches a prompt regression today. A throwaway version found most of the
  issues listed in "Behavior that models depend on" in `docs/architecture.md`, and the scores in the
  README come from it.
- **Linter, formatter, and type checks.** For example ESLint, Prettier, and `tsc --checkJs` on the JSDoc types.
- **Type declarations.** Generate `.d.ts` files for TypeScript users.
- **Continuous integration.** Run the tests on Node 24 and 26.
- **Publishing.** Choose a license and an npm name, and remove `private` from `package.json`.
- **Command line.** Run an agent from a terminal. Seen in: [Tiny Agents][tiny].
- **Share agents.** Save an agent to a folder and load it again.
  Seen in: [smolagents][sm-agents] (`save`, `from_folder`, `push_to_hub`).

[sm-agents]: https://huggingface.co/docs/smolagents/reference/agents
[sm-models]: https://huggingface.co/docs/smolagents/reference/models
[sm-tools]: https://huggingface.co/docs/smolagents/reference/tools
[sm-memory]: https://huggingface.co/docs/smolagents/tutorials/memory
[sm-secure]: https://huggingface.co/docs/smolagents/tutorials/secure_code_execution
[sm-inspect]: https://huggingface.co/docs/smolagents/tutorials/inspect_runs
[tiny]: https://huggingface.co/blog/tiny-agents
[oai-lifecycle]: https://cdn.jsdelivr.net/npm/@openai/agents-core@0.8.5/dist/lifecycle.d.ts
[oai-guard]: https://openai.github.io/openai-agents-js/guides/guardrails/
[oai-hitl]: https://openai.github.io/openai-agents-js/guides/human-in-the-loop/
[or-hooks]: https://openrouter.ai/docs/agent-sdk/call-model/lifecycle-hooks
[ai-loop]: https://ai-sdk.dev/docs/agents/loop-control
[mastra]: https://mastra.ai/docs/agents/overview
[mastra-proc]: https://mastra.ai/docs/agents/processors
[ol-chat]: https://docs.ollama.com/api/chat
[ol-tools]: https://docs.ollama.com/capabilities/tool-calling
[ol-format]: https://docs.ollama.com/capabilities/structured-outputs
[ivm]: https://github.com/laverdet/isolated-vm
[quickjs]: https://github.com/justjake/quickjs-emscripten
