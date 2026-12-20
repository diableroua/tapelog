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

- `pnpm start`: build the interface and run the terminal at http://127.0.0.1:8377
- Interface development: `TAPELOG_DEV=1 node apps/service/src/main.ts` and `pnpm exec vite apps/web`
- `pnpm test`, `pnpm check` (formatting and types), `pnpm format`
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

## Interface structure (`apps/web/src`)

- `components`: universal, know nothing about trading. `features`: one folder per independent part. `hooks`, `lib`, `api`: shared code. `app` puts features together.
- Dependencies go one way: `app` → `features` → `components`, `hooks` → `lib`, `api`. A feature never imports another feature.
- One component per `.tsx` file, in a folder of its own with `index.ts` and, when needed, `Name.module.css`.
- `types.ts`, `constants.ts`, `helpers.ts` and hooks sit next to the components that share them. Helpers have tests.
- Live data arrives twice a second. Subscribe with `useLive` in the component that shows it, not in `App`.
- Text fields use `DraftInput`: a plain controlled input loses unfinished text when something redraws it.

## Style

- Indent with tabs, width 4. Prettier decides the rest: run `pnpm format` after editing.
- Minimal code and dependencies, nothing built ahead of the spec.
- One task, one branch. Commit and push only when asked.
