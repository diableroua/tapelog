---
name: check-hypothesis
description: Test a trading hypothesis or Tapelog label on history. Use for "does this condition work" questions, threshold tuning, and judging results after costs.
---

Calculation rules: "Testing on history" in `docs/spec.md`.

1. Before calculating, write down in `docs/hypotheses.md`: condition, direction, horizon, period, expected result.
2. Tune thresholds only on the training period. Count every variant tried.
3. Merge overlapping cases into one.
4. Check 5 cases by hand against raw trades: label time, entry, exit, costs.
5. If the training result holds, freeze the condition and calculate the holdout once. Do not adjust it afterwards.
6. Record the verdict: **confirmed**, **not confirmed** or **not enough data**, with the case count, interval and number of variants tried.

"Confirmed" requires the whole 95% interval after costs to be above zero on the holdout, and a result better than the baseline.
If a result looks too good, first look for a bug or look-ahead.
