---
name: exchange-connector
description: Add or fix a Tapelog exchange connector (trade stream, REST). Use when connecting a new exchange, when an exchange API changes, or when data has gaps or duplicates.
---

1. Read `docs/exchanges.md` and `packages/exchanges/CLAUDE.md`. Check anything unverified against the live API and update the file with the date.
2. Save small samples of real responses (stream, REST) as test fixtures.
3. Implement `Exchange` from `packages/exchanges/src/types.ts` in a folder of its own under `packages/exchanges/src/`, like the OKX one, and add it to `apps/service/src/startService.ts`. Share `openSocket`, `RateLimiter` and `fetchJson`. Tests first, then code.
4. Run it live on a separate database (below) and compare volumes with the exchange's 1-minute candles. Explain or fix any difference.

## The interface

- `listTickers()`: tickers that trade now, quoted in dollars or dollar stablecoins, most traded first. One without a price or turnover in the answer is listed with null, never left out or given a zero.
  - `base` is the priced unit with any multiplier prefix: `1000PEPE` on Binance and Bybit, Hyperliquid's `kPEPE` normalized to `1000PEPE`, `PEPE` on OKX. Columns are matched by it, so the same base must mean the same price on every exchange.
  - `contractSize` is the size of one contract in the exchange's own unit (Binance COIN-M: USD, OKX: coins), null when sizes are in coins. Only the connector reads it.
- `openStream(instrument, handlers, after)` keeps the stream open until the returned function is called.
  - `onTrade(trade, isNext)`: size in coins, time in ms, aggressor side; never the same trade twice. `isNext` is true only when it is certain that no trade was missed since the previous one.
  - `after` is the last stored trade, the restart seed: never pass it or older trades again, and pass the first new trade as next only when nothing can be missing since `after`.
  - `onMissed(after, before)`: trades between two passed ones turned out to be missing, though `before` was passed as next. Call it once per `before`; the service cuts its stored data there and loads them as a hole.
  - `onState(isConnected)`: from `openSocket`, which pings, reconnects with a growing random delay, restarts after 15 s of silence or when a handler throws, and reports connected only after `isSubscribed`.
- `loadHole(instrument, { after, before })` yields every trade after `after` up to, not including, `before`, in batches and in order, from REST alone. The service asks only for holes of at most 1 h. It throws when any of them cannot be loaded, never skips silently. The service keeps what was stored before an error and tries again later. Trades that the exchange does not offer by its own rules are a `HistoryLimit`, not a plain error (Bybit, Hyperliquid; Binance and OKX have none): the service never tries that hole again. A list that is only late is a plain error.

## Ids decide the tools

- Consecutive ids (Binance, OKX): `packages/exchanges/src/sequential/passNew.ts` drops old trades and marks `isNext` by id + 1; `packages/exchanges/src/sequential/loadHole.ts` asks REST for the trades from an id on and throws at a jump in ids.
- Unordered ids (Bybit, Hyperliquid): `RecentIds` drops duplicates and passes the first trade of a new connection as not next. Call `snapshot(trades)` with a list of latest trades the connection starts with (it proves continuity when it holds the last trade and reports skipped trades through `onMissed`), or `reconnect()` when there is none.
- Holes with unordered ids: `packages/exchanges/src/tradesOfHole.ts` takes them from the list of latest trades by the ids at both ends, and tells when the list does not reach back to the hole.

## Tests

- Aggressor side: buy and sell. Size in coins and USD, including contract size and multiplier prefixes.
- The same trade from the stream and REST gives the same result, and duplicates are dropped.
- A restart with `after`, a reconnection, a list that skipped a trade, and a hole across midnight.

## Live check

Never use the user's database (`TAPELOG_DB` defaults to data/tapelog.db) or port 8377: the user's terminal may be running on them. Start a separate service from the repository root. The service chooses USD-M tickers itself: at its start and then hourly it starts every ticker of every crypto coin that turns over `TAPELOG_COIN_IN_USD` or more on Binance, on all four exchanges, from the user's IP. So set a high limit, which only the largest coins pass; without it about 100 tickers start. Prefer a new database file: a copy also records the spot and COIN-M tickers of the user, and the coins chosen in it stay until they were below `TAPELOG_COIN_OUT_USD` for 3 days, whatever the upper limit, on the same per-IP limits (Hyperliquid: 10 connections). Use a copy only when the test needs stored data:

```bash
DB=/path/outside/the/repo/tapelog-test.db
# Only for a copy: a consistent snapshot even while the user's terminal writes.
node -e "new (require('node:sqlite').DatabaseSync)('data/tapelog.db', { readOnly: true }).exec(\"VACUUM INTO '$DB'\")"
TAPELOG_COIN_IN_USD=5000000000 TAPELOG_DB="$DB" TAPELOG_PORT=8390 node apps/service/src/main.ts
```

`GET /api/coins` shows the chosen coins with their turnover, and what failed in the last check: lower the limit when the coin you need is missing. USD-M tickers cannot be added or stopped by hand (the answer is 400). Only spot and COIN-M ones are: `curl -X POST -H 'Origin: http://127.0.0.1:8390' 'http://127.0.0.1:8390/api/markets?exchange=Binance&type=spot&symbol=BTCUSDT'`; changes need that Origin. A new database begins with Binance USD-M BTCUSDT and ETHUSDT (`packages/engine/src/storage/migrations.ts`), which the first check stops when their coins are not chosen. `GET /api/status` shows the connection, errors and the stored intervals. Volume by minute: `SELECT minute, sum(buyUsd + sellUsd) FROM cells WHERE market = ? GROUP BY minute` on the test database. Also stop and start the service to check the restart, and stop only the process you started.

Exchange quirks must not leave the connector's folder.
