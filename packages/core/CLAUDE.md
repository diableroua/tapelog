# Core

Pure calculations used by the service and the research. The interface takes only `levelOf` from here. Definitions and parameters: `docs/spec.md`.

## Where to look

- Grouping trades into series, effect in bps: `series.ts`
- Percentiles, size classes, labels, metric parameters (`DEFAULTS`): `labels.ts`, `rolling-rank.ts`
- 1-second bars, volume by level, retention and reversal from bars, level history for the terminal: `bars.ts`
- Level bucket, visits, held/broken: `levels.ts`
- Level step for a ticker: `steps.ts`
- Entry and exit prices, overlapping cases: `outcome.ts`. Bootstrap: `stats.ts`. Both are for research only.

## Rules

- No dependencies, DOM, Node API, timers or system clock. `.claude/hooks/check-core.mjs` checks this after the Edit and Write tools, but not after changes made from a shell.
- Every change comes with a test. Check new formulas against a hand-calculated example.
- Input comes in time order. A result at time t uses nothing after t.

## Not visible from the code

- Stored data depends on `sizeBin`, `effectBin`, `levelOf` and the base step. Changing them makes old rows incomparable with new ones: plan a migration or a reload.
- SQL repeats the rule of `levelOf` in `apps/service/src/storage/SeriesStore.ts`: change both.
- `levelHistory` takes parts without holes. Never join them: a price after a hole must not decide a visit made before it.
- Reversal is calculated twice: from trades in `Labeler` (research) and from bars in `aftermath` (terminal, accurate to one second).

## After a change

`pnpm test`. If labels or levels could change, also run `pnpm check-history BTCUSDT` or `pnpm check-levels BTCUSDT` before and after, and compare.
