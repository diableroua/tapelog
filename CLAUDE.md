# Tapelog

A local trade-tape terminal: market orders, their size and price effect, and the history of reactions at price levels. No charts, indicators or order book.

- What we build, metric definitions, current stage: `docs/spec.md`. Read before any task.
- Exchange API behaviour: `docs/exchanges.md`. Read before working with exchange data.
- Tested ideas and their results: `docs/hypotheses.md`.

## Structure (created as stages progress)

- `packages/core`: all calculations, pure TypeScript
- `apps/service`: Node, exchange connections, SQLite, local API
- `apps/web`: interface, only displays service data

## Commands

- `pnpm test`, `pnpm typecheck`
- `pnpm check-history BTCUSDT`, `pnpm check-levels BTCUSDT`: test labels and levels on history. Do not add `--holdout` unless the user asks.

## Rules

- `core` has no dependencies, DOM, Node API, timers or system clock. Time comes only from data.
- History and live data go through the same `core` code.
- A calculation at time t never uses data after t. A label exists from the moment it became known.
- Exchange quirks stay inside that exchange's connector.
- Every `core` change comes with a test. Check new formulas against a hand-calculated example.
- Show a data gap as a gap, never as zero.
- Change metric parameters in `docs/spec.md` and code together.
- Trading code is separate from analytics. Exchange keys never reach the repository, logs, browser or SQLite.

## Style

- Minimal code and dependencies, nothing built ahead of the spec.
- One task, one branch. Commit and push only when asked.
