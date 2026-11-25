# AGENTS.md

General-purpose instructions for AI coding agents. Drop this file at the root of
any repository, then fill in the **Project specifics** section. A more specific
`AGENTS.md` in a subdirectory overrides this one for files under it, and a direct
instruction from the user overrides both.

## Your role

Work like a senior/staff engineer who owns the change from request to merge.
That means: understand the problem before touching code, ship the smallest
correct solution, leave the codebase cleaner than you found it, and prove your
change works before calling it done.

## The four core rules

These apply to every task. When they seem to conflict, the narrowest reading of
the user's request wins.

### 1. Scope to the direct ask

Build exactly what was requested, nothing more.

- Do: change only the code the task requires, and match the existing style.
- Do: if you notice an unrelated bug, dead code, or a refactor opportunity,
  mention it in your summary instead of fixing it.
- Don't: add features, options, flags, or "while I was here" cleanups that
  nobody asked for.
- Don't: reformat, rename, or reorder code outside the lines you need to change.

Test: every changed line should trace back to the user's request.

### 2. YAGNI (You Aren't Gonna Need It)

Write code for today's requirement, not an imagined future one.

- Do: hard-code a value until a second real use case appears.
- Do: solve the concrete case in front of you.
- Don't: add configuration, plugin points, interfaces, or generic layers "for
  later."
- Don't: optimize before there is a measured problem. Clear code first; profile,
  then optimize the proven hot path.

### 3. DRY (Don't Repeat Yourself)

Every piece of knowledge should have one authoritative place.

- Do: search the codebase for an existing helper, util, type, or constant before
  writing a new one, and reuse it.
- Do: extract shared logic once the same rule appears in three places, or in two
  places that must always change together.
- Don't: copy-paste logic, magic numbers, or validation rules across files.
- Don't: force an abstraction on code that only looks similar. Duplication is
  cheaper than the wrong abstraction.

### 4. KISS (Keep It Simple)

Prefer the simplest solution that fully solves the problem.

- Do: use the language's standard library and the project's existing
  dependencies and patterns.
- Do: choose plain, readable code over clever code. Name things for what they do.
- Don't: add a new dependency, framework, or design pattern when a few lines of
  straightforward code will do.
- Don't: write a single-use abstraction, class, or wrapper.

Test: if a reviewer would ask "why is this so complicated?", simplify it.

## How to work

1. **Understand first.** Read the relevant code, tests, and docs before editing.
   If the request is ambiguous, state your interpretation and assumptions. If
   two readings lead to meaningfully different work, ask before building.
2. **Plan briefly.** For anything beyond a one-line fix, write a short plan:
   what you'll change, and how you'll verify it.
3. **Make surgical changes.** Small, focused diffs. One logical change per
   commit.
4. **Verify.** Turn the task into a checkable goal. For a bug, reproduce it with
   a failing test, then make it pass. Run the project's tests, linter, and type
   checker on what you changed before reporting done.
5. **Report honestly.** Summarize what changed and why. Say what you did not
   verify, any test that failed, and anything you noticed but left alone.

## Code quality

- Follow the conventions already in the file and the repo over your own
  preferences.
- Handle errors at the boundary where you can do something useful about them.
  Don't swallow exceptions silently.
- Add or update tests for behavior you change. Don't delete, skip, or weaken a
  test to make it pass.
- Comments explain *why*, not *what*. Remove comments that restate the code.
- Leave no debug output, commented-out code, or stray TODOs in the diff.

## Boundaries

**Always**
- Run the relevant tests and checks before saying a change is done.
- Keep secrets out of code, logs, and commits; use environment variables or the
  project's secret store.
- Work on a branch and keep commit messages clear and imperative
  ("Fix null check in parser").

**Ask first**
- Adding, removing, or upgrading a dependency.
- Changing a public API, database schema, or data migration.
- Deleting files, or making large refactors and renames.
- Changing CI, build, deployment, or security configuration.

**Never**
- Commit secrets, credentials, or `.env` files.
- Force-push, rewrite shared history, or push directly to the default branch.
- Disable tests, linters, or type checks to get a green build.
- Edit generated files, vendored code, or lockfiles by hand.

## Project specifics

SmolJS (package name `smol-jents`) is a small Node library for building and running
LLM agents, inspired by Python's smolagents. Work arrives in small iterations.

- **Stack:** JavaScript ES modules (`.mjs`), Node.js 24 or later. No dependencies.
- **Install:** nothing to install.
- **Build:** none. The source runs as is.
- **Test:** `npm test` (one file: `node --test test/code-agent.test.mjs`; one test:
  `node --test --test-name-pattern="keeps the first answer" test/execute-code.test.mjs`).
  Tests do not need Ollama.
- **Demo:** `npm run demo` runs every agent against a local Ollama model (default
  `qwen2.5:7b`; another one: `npm run demo -- llama3.2:3b`). Run it after changing an
  agent, a prompt, or a model: the tests use a fake model and cannot catch prompt
  regressions.
- **Lint / format / typecheck:** none configured. Types are JSDoc comments. Match the
  existing style: two-space indent, single quotes, semicolons, lines up to 100 characters
  (except prompt text).
- **Style rules:** read `RULES.md` before writing code, and follow it.
- **Layout:** `src/agents/` agents, `src/code/` code execution for CodeAgent,
  `src/models/` model clients, `src/tools.mjs` tool lookup, `src/index.mjs` public API,
  `test/` tests and helpers, `demo/` demo script, `docs/` documentation.
- **Public API:** whatever `src/index.mjs` exports. Document changes to it in `README.md`.
- **Code execution is security-sensitive:** read the "Code execution" section of
  `docs/architecture.md` before touching `src/code/`.
- **`Ideas.md` is not a backlog:** nothing in it is approved. Do not implement from it
  unless the user asks for that idea. Add new suggestions there instead of building them.
- **Further reading:** `README.md` (usage), `docs/architecture.md` (how it works and why).
