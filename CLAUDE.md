# Tapelog

A trade-tape terminal: market orders, their size and price effect, and the history of reactions at price levels. No charts, indicators or order book. It runs locally today; a hosted version with sign-in is planned.

- What we build, metric definitions, current stage: `docs/spec.md`. Read before any task.
- Exchange API behaviour: `docs/exchanges.md`. Read before working with exchange data.
- Tested ideas and their results: `docs/hypotheses.md`.
- Decisions, their reasons and what they replaced: `docs/decisions.md`. Add an entry when the user decides something that changes the spec.

## Structure

- `packages/core/` (guide): calculations of the terminal, pure TypeScript, also used by research
- `packages/contracts/`: markets, API types and the request guard shared by the service and the interface
- `packages/exchanges/` (guide): the `Exchange` interface and one folder per exchange that implements it
- `packages/engine/` (guide): loading, storage and level queries
- `apps/service/` (guide): runs the engine in Node: database file, workers, local API
- `apps/research/` (guide): tests of hypotheses on history
- `apps/web/` (guide): interface, only displays service data
- `browser-test/`: the main scenario in a real browser. All it knows about the service is in `browser-test/terminal/`

## Commands

- `pnpm start`: build the interface and run the whole terminal at http://127.0.0.1:8377, one Ctrl+C stops it
- Interface development at http://127.0.0.1:3000: `TAPELOG_DEV=1 node apps/service/src/main.ts` (the service alone) and `pnpm --filter @tapelog/web dev`
- `pnpm test`, `pnpm check` (formatting, types and lint), `pnpm lint`, `pnpm format`
- `pnpm test:browser`: build the interface and test the main scenario in Chromium, with a fake exchange and a temporary database. Once before: `pnpm exec playwright install chromium`. Not in a folder a terminal is running from: the build replaces its files
- `pnpm check-history BTCUSDT`, `pnpm check-levels BTCUSDT`: test labels and levels on history. Do not add `--holdout` unless the user asks.

## Rules

- `core` has no dependencies, DOM, Node API, timers or system clock. Time comes only from data.
- History and live data go through the same `core` code.
- A calculation at time t never uses data after t. A label exists from the moment it became known.
- Exchange quirks stay inside that exchange's connector.
- Show a data gap as a gap, never as zero.
- An unknown value stays unknown: never a number, an empty result or another normal value.
- Every trade counts exactly once: volumes are never doubled or lost. Ranks and percentiles are checked against a hand-calculated example when their code changes.
- Nothing is lost silently: a skipped trade, a hole or a failed save is reported, and what was not saved becomes a hole.
- Loading, ranking and saving run at the same time: check a change for races between them. Close every socket, worker, statement and timer, and keep memory bounded.
- Change metric parameters in `docs/spec.md` and code together.
- A change of behaviour has a test that fails without it. No test's result depends on the wall clock, the internet or real sleeps, and no test computes its expected value with the code under test.
- Agents never run the service, tests or trials on the user's database, `tapelog.db` in the folder data, or on port 8377: the user's terminal may be running. Use a temporary file and another port. Real data comes from a copy, made read-only as the skill `exchange-connector` says.
- Trading code is separate from analytics. Exchange keys never reach the repository, logs, browser or SQLite.

## Module guides

Each module marked above has its own `CLAUDE.md`: where to look for a task, what the code does not show, what to check after a change.

- Read the guide of a module before its code, then open only the files the task needs. A guide never replaces reading the code you are about to change.
- When a guide and the code disagree, the code is right: fix the guide.
- Update a guide in the same commit when a boundary, a rule or a location changes, not after every edit. Do not retell the code: keep a guide under 40 lines. `guides.test.ts` checks that the paths in guides exist.

## Process

- Developed by the process of Superpowers, beginning with its skill `superpowers:brainstorming`. The plugin `stage-link` names the next stage and adds ours: evidence-tests, change-review, spec-sync. Apart from the reviewers below, nothing here repeats them. The plugins are named in `.claude/settings.json`.
- Designs and plans go into folders of `docs/` named designs and plans, made with the first one.
- Build in a worktree. Set-up: `pnpm install`. Tests before the first change: `pnpm test`.
- Agents of this project: `developer` for tasks, `small-task` for small ones with a known solution, `test-engineer` for tests.
- Each task is reviewed by `change-review:task-reviewer` right after it is built, the whole branch by `change-review:review` before the merge.
- Outside the process: tests of hypotheses, by the `check-hypothesis` skill and the `researcher` agent.

## Style

- Airbnb style: 2 spaces, 100 columns, rules in `eslint.config.mjs`. A rule is an error or off with a reason there. Prettier decides the layout: run `pnpm format` after editing.
- Minimal code and dependencies, nothing built ahead of the spec.
- Add an interface where there are or will be several implementations, not for every class.
- Everything committed is in English.
- One task, one branch. Commit and push only when asked.
