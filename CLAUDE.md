# Tapelog

A local trade-tape terminal: market orders, their size and price effect, and the history of reactions at price levels. No charts, indicators or order book.

- What we build, metric definitions, current stage: `docs/spec.md`. Read before any task.
- Exchange API behaviour: `docs/exchanges.md`. Read before working with exchange data.
- Tested ideas and their results: `docs/hypotheses.md`.

## Structure

- `packages/core`: all calculations, pure TypeScript
- `packages/contracts`: markets and API types shared by the service and the interface
- `packages/exchanges`: the `Exchange` interface and one folder per exchange that implements it
- `apps/service`: feeds, SQLite, local API
- `apps/research`: tests of hypotheses on history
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

## Service structure (`apps/service/src`)

- `feed`: takes live trades, fills holes, ranks. `storage`: SQLite. `levels`, `marks`: what is read for the interface. `server`: HTTP only. `main.ts` is the only place that creates and connects them, and the only one that names an exchange. `Recorder` in `feed` starts and stops a `Feed` for every ticker the user chose.
- Other folders are imported through their `index.ts`; tests may reach inside.
- `storage` has one class per table group. SQL stays there. Change the schema only by adding an entry to `migrations.ts`.
- Add an interface where there are or will be several implementations, not for every class.
- `Feed` is tested with a fake `Exchange` and an in-memory database.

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
