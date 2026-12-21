# Core

Pure calculations used by the service and the research. The interface takes only `levelOf` from here. Definitions and parameters: `docs/spec.md`.

## Where to look

- Grouping trades into series, effect in bps: `series/`
- Metric parameters: `params.ts`
- Percentiles, size classes, pushed and absorbed labels: `ranking/`
- 1-second bars, volume by level, retention and reversal from bars: `bars/`
- Level bucket, visits, held/broken, level history, level step for a ticker, aligning markets and confirmation: `levels/`

## Rules

- Code that only research uses lives in `apps/research/`. It moves here when the terminal needs it too.
- No dependencies, DOM, Node API, timers or system clock. `.claude/hooks/check-core.mjs` checks this after the Edit and Write tools, but not after changes made from a shell.
- Every change comes with a test. Check new formulas against a hand-calculated example.
- Input comes in time order. A result at time t uses nothing after t.
- An off-book trade (`Trade.offBook`) adds only to level cells: `SeriesBuilder` ignores it and `Aggregator` keeps it out of bars, so nothing that reads prices sees it.

## Not visible from the code

- Stored data depends on `sizeBin`, `effectBin`, `levelOf` and the base step. Changing them makes old rows incomparable with new ones: plan a migration or a reload.
- SQL repeats the rule of `levelOf` in `apps/service/src/storage/SeriesStore.ts`: change both.
- `levelHistory` takes parts without holes. Never join them: a price after a hole must not decide a visit made before it.
- Reversal is calculated twice: from trades in `apps/research/src/labels/Labeler.ts` and from bars in `aftermath` (terminal, accurate to one second).

## After a change

`pnpm test`. If labels or levels could change, also run `pnpm check-history BTCUSDT` or `pnpm check-levels BTCUSDT` before and after, and compare.
