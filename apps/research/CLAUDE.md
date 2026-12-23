# Research

Command-line tests of hypotheses on archives. Method: "Testing on history" in `docs/spec.md`. Results: `docs/hypotheses.md`. Steps for a new test: the `check-hypothesis` skill.

## Where to look

- Reading archives day by day: `src/replay.ts`. Fee, costs and the hour-of-day baseline: `src/costs.ts`
- Labels as predictors: `src/check-history.ts`
- Level history as a predictor: `src/check-levels.ts`
- Labels as a stream of events, with reversal: `src/labels/`. Counters by level: `src/levels/`
- Entry and exit prices, overlapping cases: `src/outcomes/`. Bootstrap: `src/stats/`

## Rules

- Never add `--holdout` unless the user asks: the holdout is looked at once per hypothesis.
- Calculations come from `packages/core/`, the same code as in the terminal. Here belong only statistics, printing and what the terminal does not use.
- Record every test in `docs/hypotheses.md`, including failed ones.

## Not visible from the code

- The scripts read only Binance USD-M tickers.
- The default period and split date are the ones used in `docs/hypotheses.md`. Other dates give results that cannot be compared with them.
- A run downloads about three months of archives if they are not there yet: gigabytes for BTCUSDT.

## After a change

Run the script on the same period before and after. Any difference needs an explanation.
