# Tapelog specification

**Current stage: 2.** Stage 1 is done, see `docs/hypotheses.md`.

## Goal

Quickly see which market orders move the price, which get absorbed, and what happened at these prices before.
Labels describe the past. A label is called a signal only after it passes a test on history.

**Out of scope:** charts, indicators, order book and limit orders, server database, accounts.

## Terms

The numbers are starting values. Tune them only on the training period.

| Term | Definition |
|---|---|
| Trade | An execution from the exchange: time, price, size in coin and USD, aggressor side |
| Series | Trades of one exchange, ticker and side with pauses of at most 50 ms. Known 50 ms after its last trade (at 200 ms, separate orders merged into series up to 20 s long). This is an approximation: exchanges do not reveal the exact size of the original order |
| Size | Series total in USD and its percentile among series of the past 24 h |
| Effect | Move from the last price before the series to its last price, in bps, signed by side |
| Efficiency | Percentile of the effect (0–100) among series of the same size class over the past 24 h. Classes: size percentiles 0–90, 90–99, 99–100 |
| Retention | Move from the price before the series to the price 10 s, 1 min and 5 min after the series became known |

The first 24 h of data are warm-up and get no labels.

### Labels

Only for series at or above the 99th size percentile.

| Label | Condition | Known |
|---|---|---|
| Pushed | Efficiency ≥ 80 and effect > 0 | Immediately |
| Absorbed | Efficiency ≤ 20 | Immediately |
| Reverted | Was pushed, then lost ≥ 50% of the effect within 1 min | When it reverts |

Other participants also move the price after a series, so we say "what happened after", not "what the order caused".

### Levels

- **Level:** a price bucket. The base step is about 0.02% of price, rounded to a convenient number (BTC: $10). The interface can use a larger step.
- **Visit:** price entered the bucket. A new visit counts only after price has moved at least one step away.
- **Reaction:** which comes first from the entry price: X in the direction of travel (**broken**) or X against it (**held**). X is at least one step. If neither happens within the horizon (5, 15 or 60 min): **no reaction**.

The bounds are symmetric, so a random walk gives about 50% held. Always show the visit count next to the share.

Level history is descriptive: on two months of data it did not predict the next reaction (hypothesis 2 in `docs/hypotheses.md`). The interface must not present levels or labels as signals.

## Screen

One column per exchange: levels on top, tape below. A summary column on the left. Price scale, scrolling and highlighting are shared.

- **Filters:** ticker, period (1h, 4h, 24h, 7d, custom), price step, minimum size, reaction horizon.
- **Tape row:** time, side, size, effect, efficiency, retention, label. Retention fills in as it becomes known.
- **Level row:** price, buys, sells, delta, trade count, visits, held/broken, largest series, last visit, comparison of the two halves of the period. Click to list large series and visits.
- **Summary:** levels of all exchanges aligned by the median price difference over the period. Shows how many exchanges confirm a level.
- Data gaps and the state of every connection are visible.
- The layout is stored as configuration.

## Architecture

```
exchanges → connectors → core → SQLite → local API → web
            └──────── apps/service ────────────┘
```

- TypeScript, pnpm workspaces, Vitest. SQLite through the built-in `node:sqlite`.
- Only the service connects to exchanges. It listens only on `127.0.0.1` and checks `Origin`.
- Storage sits behind an interface so that a server can be added later.
- **Stored:** 1-second OHLC bars, a "minute × base step" summary, large series with labels, gap intervals. Raw trades are not stored in the database; daily archives can be downloaded again.
- **Loading a period:** closed days from the archive, the rest through REST, then the live stream. No duplicates or holes at the joins.
- Choose Electron or Tauri packaging before stage 5.

## Testing on history

- Entry: the first trade at least 1 s after the label is known.
- Costs: 5 bps fee per side plus configurable slippage.
- Baseline: average move in the same hours of the day over the period.
- Result: case count, mean, median, 95% block bootstrap interval, breakdown by month.
- Holdout: the last 30% of the time. Looked at once per hypothesis.
- Record every test, including failed ones, in `docs/hypotheses.md`.

## Stages

1. **Test the idea (done).** Binance BTCUSDT and ETHUSDT archive for 3 months → series → labels → command-line result.
   Done when: a hand-checked example matches the calculation, and conclusions for pushed, absorbed and reverted are recorded at 5, 15 and 60 min.
2. **Binance terminal.** Service, tape, level table.
   Done when: a full day has no unexplained gaps; the same stream gives identical results in a batch and trade by trade.
3. **More exchanges.** OKX, columns and summary, then Bybit and Hyperliquid.
4. **Convenience.** Any ticker, draggable windows, alerts.
5. **Trading.** Needs its own specification before any code.

### Groundwork for trading

For now, only keep price step, minimum lot and contract size for each ticker. Requirements for stage 5:

- execution in a separate module; the exchange is the source of truth for orders and positions;
- stop and take-profit orders live on the exchange;
- keys in the OS secure storage, without withdrawal permission;
- testnet and risk limits first.
