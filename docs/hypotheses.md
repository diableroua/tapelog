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

## 2. Level history predicts the next reaction

- **Recorded:** 2026-12-20, before the first calculation.
- **Data:** Binance BTCUSDT and ETHUSDT. Training visits from 2026-09-28 (7 days of history first) to 2026-11-21. Holdout starts on 2026-11-22.
- **Levels:** step $50 for BTC and $2 for ETH, about 0.1% of price.
- **Reaction:** X = 20 and 40 bps, horizon 60 min.
- **Lookback:** 24 h and 7 days before the visit. Only reactions already finished by the visit count.
- **Conditions at the visit:**
  - `held`: at least 3 finished reactions, held share ≥ 2/3. Trade against the approach.
  - `broken`: at least 3 finished reactions, held share ≤ 1/3. Trade with the approach.
  - `absorbed`: at least 3 absorbed series at the level, on the side of the approach. Trade against the approach.
  - `volume`: level volume in the top 10% of levels traded in the lookback. Trade against the approach.
  - `absorbed-top`: absorbed volume on the side of the approach in the top 10% of levels. Trade against the approach. Added before its first calculation, after a 4-day trial run showed that `absorbed` is true for 79–98% of visits and barely selects anything.
- **Trade:** enter 1 s after the visit starts, exit at ±X or at the horizon. Costs 10 bps round trip, zero slippage.
- **Baseline:** the same trade on all visits.
- **Expectation:** the move beats both the baseline and the costs.
- **Variants:** 5 conditions × 2 lookbacks × 2 X × 2 tickers = 40.

### Result: not confirmed

Training period 2026-09-28 to 2026-11-21. Mean move in bps before costs, 95% interval in brackets, lookback 24 h / 7 days:

| X | Condition | BTCUSDT | ETHUSDT |
|---|---|---|---|
| 20 | all visits | 0.17 (-0.29 … 0.64) | 0.02 (-0.33 … 0.39) |
| 20 | held | -0.78 (-1.41 … -0.11) / -0.38 (-1.19 … 0.55) | -0.05 (-0.64 … 0.56) / 0.02 (-0.57 … 0.64) |
| 20 | broken | -0.39 (-1.19 … 0.35) / -0.30 (-1.25 … 0.55) | -0.73 (-1.34 … -0.22) / -1.11 (-1.97 … -0.38) |
| 20 | absorbed | 0.38 (-0.16 … 0.92) / 0.39 (-0.05 … 0.80) | 0.20 (-0.18 … 0.63) / 0.09 (-0.29 … 0.50) |
| 20 | absorbed-top | -0.63 (-1.58 … 0.28) / -0.22 (-1.34 … 1.02) | -0.30 (-0.95 … 0.39) / -0.42 (-1.22 … 0.46) |
| 20 | volume | 0.78 (-0.21 … 1.92) / 0.67 (-0.81 … 2.15) | 0.05 (-0.72 … 0.94) / 0.09 (-0.69 … 1.08) |
| 40 | all visits | 0.87 (-0.37 … 2.12) | -0.31 (-1.24 … 0.78) |
| 40 | held | -0.97 (-2.56 … 0.56) / -0.45 (-2.40 … 1.64) | -0.45 (-1.95 … 1.01) / 0.78 (-0.90 … 2.44) |
| 40 | broken | 0.73 (-1.39 … 2.64) / 0.08 (-2.04 … 2.01) | -0.24 (-2.10 … 1.67) / 0.11 (-2.19 … 2.41) |
| 40 | absorbed | 1.23 (-0.23 … 2.48) / 0.91 (-0.49 … 2.14) | 0.84 (-0.22 … 1.83) / 0.72 (-0.43 … 1.83) |
| 40 | absorbed-top | 0.18 (-1.86 … 2.18) / 0.35 (-1.91 … 2.88) | -0.50 (-2.27 … 1.23) / -1.49 (-3.27 … 0.73) |
| 40 | volume | 0.79 (-1.32 … 2.96) / 1.36 (-1.26 … 4.38) | 0.17 (-1.84 … 2.38) / -0.35 (-2.34 … 2.00) |

- The held share is 47–53% for every condition: past reactions, absorption and volume do not predict the next reaction.
- No interval reaches half of the 10 bps cost, in either direction. Each cell has 507 to 8,914 non-overlapping cases.
- Three of 40 intervals exclude zero, all against the stated direction and around 1 bp.
- **Holdout not used**: the training result already rejects the hypothesis.
- Separate code reproduced all 1,016 visits of one part-day, and for six BTC cases the held, broken and volume conditions, entry, exit and result.
- **Limits:** two months with a strong fall (BTC from about $81,000 to $59,000), one level step per ticker, one horizon, one exchange.
