# Tested hypotheses

Rules: "Testing on history" in `docs/spec.md`. Write the condition down before calculating.

## 1. Labels of large series

- **Recorded:** 2026-12-20, before the first calculation.
- **Data:** Binance BTCUSDT and ETHUSDT, 2026-09-20 to 2026-12-19. The first day is warm-up. Holdout starts on 2026-11-22.
- **Conditions:** labels with the parameters from the specification, no tuning.
- **Direction:** pushed with the series, absorbed against it, reverted against it.
- **Horizons:** 5, 15 and 60 min.
- **Costs:** 10 bps round trip, zero slippage (favours the hypothesis).
- **Expectation:** the move in the given direction beats both the baseline and the costs.
- **Variants:** 3 labels × 3 horizons × 2 tickers = 18.

### Result: not confirmed

Training period 2026-09-21 to 2026-11-21, mean move in bps before costs, 95% interval in brackets:

| Label | Min | BTCUSDT | ETHUSDT |
|---|---|---|---|
| Pushed | 5 | -0.04 (-0.40 … 0.28) | -0.17 (-0.54 … 0.17) |
| Pushed | 15 | -0.69 (-1.41 … -0.01) | -0.57 (-1.47 … 0.35) |
| Pushed | 60 | 0.16 (-1.97 … 2.22) | 0.57 (-2.81 … 4.07) |
| Absorbed | 5 | -0.48 (-0.78 … -0.18) | -0.23 (-0.56 … 0.10) |
| Absorbed | 15 | -0.13 (-0.70 … 0.42) | -0.32 (-1.14 … 0.55) |
| Absorbed | 60 | 0.39 (-2.07 … 2.86) | 1.62 (-1.16 … 4.65) |
| Reverted | 5 | 0.31 (-0.07 … 0.72) | 0.24 (-0.15 … 0.66) |
| Reverted | 15 | 0.59 (-0.26 … 1.54) | 0.04 (-0.86 … 0.97) |
| Reverted | 60 | 0.21 (-2.28 … 2.68) | -0.75 (-4.30 … 2.85) |

- Each cell has 1,267 to 9,645 non-overlapping cases. Every interval lies well below the 10 bps cost, in either direction.
- Two intervals exclude zero, both against the stated direction and under 1 bp.
- About 75% (BTC) and 81% (ETH) of pushed series lost half of their move within a minute.
- Five BTC cases were recomputed from raw trades with separate code: size, effect, size percentile, entry, exit and move matched.
- **Holdout not used**: the training result already rejects the hypothesis.
- **Not tested:** labels combined with levels, repeated series at one price, or other filters.
