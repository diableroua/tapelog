# Research

Command-line tests of hypotheses on archives. Method: "Testing on history" in `docs/spec.md`. Results: `docs/hypotheses.md`. Steps for a new test: the `check-hypothesis` skill.

## Where to look

- Reading archives day by day, fee: `src/replay.ts`
- Labels as predictors: `src/check-history.ts`
- Level history as a predictor: `src/check-levels.ts`

## Rules

- Never add `--holdout` unless the user asks: the holdout is looked at once per hypothesis.
- Calculations come from `packages/core/`, the same code as in the terminal. Only statistics and printing belong here.
- Record every test in `docs/hypotheses.md`, including failed ones.

## Not visible from the code

- The scripts read only USD-M tickers.
- The default period and split date are the ones used in `docs/hypotheses.md`. Other dates give results that cannot be compared with them.
- A run downloads about three months of archives if they are not there yet: gigabytes for BTCUSDT.

## After a change

Run the script on the same period before and after. Any difference needs an explanation.
