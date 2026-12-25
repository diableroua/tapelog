---
name: exchange-connector
description: Add or fix a Tapelog exchange connector (trade stream, REST, archive). Use when connecting a new exchange, when an exchange API changes, or when data has gaps or duplicates.
---

1. Read `docs/exchanges.md` and `packages/exchanges/CLAUDE.md`. Check anything unverified against the live API and update the file with the date.
2. Save small samples of real responses (stream, REST, archive) as test fixtures.
3. Implement `Exchange` from `packages/exchanges/src/types.ts` in a folder of its own under `packages/exchanges/src/`, like the OKX one, and add it to `apps/service/src/startService.ts`. Share `openSocket`, `RateLimiter` and `fetchJson`. Tests first, then code.
4. Run it live on a separate database (below) and compare volumes with the exchange's 1-minute candles. Explain or fix any difference.

## The interface

- `listTickers()`: tickers that trade now, quoted in dollars or dollar stablecoins, most traded first.
  - `base` is the priced unit with any multiplier prefix: `1000PEPE` on Binance and Bybit, Hyperliquid's `kPEPE` normalized to `1000PEPE`, `PEPE` on OKX. Columns are matched by it, so the same base must mean the same price on every exchange.
  - `contractSize` is the size of one contract in the exchange's own unit (Binance COIN-M: USD, OKX: coins), null when sizes are in coins. Only the connector reads it.
- `openStream(instrument, handlers, after)` keeps the stream open until the returned function is called.
  - `onTrade(trade, isNext)`: size in coins, time in ms, aggressor side; never the same trade twice. `isNext` is true only when it is certain that no trade was missed since the previous one.
  - `after` is the last stored trade, the restart seed: never pass it or older trades again, and pass the first new trade as next only when nothing can be missing since `after`.
  - `onMissed(after, before)`: trades between two passed ones turned out to be missing, though `before` was passed as next. Call it once per `before`; the service cuts its stored data there and loads them as a hole.
  - `onState(isConnected)`: from `openSocket`, which pings, reconnects with a growing random delay, restarts after 15 s of silence or when a handler throws, and reports connected only after `isSubscribed`.
- `loadHole(instrument, { after, fromTs, before })` yields every trade after `after` (or from `fromTs` without it) up to, not including, `before`, in batches and in order. It throws when any of them cannot be loaded, never skips silently. The service keeps what was stored before an error and tries again later. Trades that the exchange does not offer by its own rules, now or ever, are a `HistoryLimit`, not a plain error (Bybit, Hyperliquid; Binance and OKX have none). Its `availableTs` is when all of the hole can be filled.

## Ids decide the tools

- Consecutive ids (Binance, OKX): `packages/exchanges/src/sequential/passNew.ts` drops old trades and marks `isNext` by id + 1; `packages/exchanges/src/sequential/loadHole.ts` takes closed archive days and REST and throws at a jump in ids. Give it `dayOffsetMs` when archive days are not UTC days, `listedTs` and `isFirst` for tickers listed within the history.
- Unordered ids (Bybit, Hyperliquid): `RecentIds` drops duplicates and passes the first trade of a new connection as not next. Call `snapshot(trades)` with a list of latest trades the connection starts with (it proves continuity when it holds the last trade and reports skipped trades through `onMissed`), or `reconnect()` when there is none.
- Holes with unordered ids: `HoleCursor` takes sources `{ trades, fromTs, toTs, isCut }` in turn. A source holds every trade in [fromTs, toTs) in the exchange's order and nothing outside, except that the first millisecond may be cut when `isCut` (lists of latest trades: `recentTrades()`). Split archives only where a millisecond ends (`packages/exchanges/src/bybit/ArchiveDays.ts`).

## Tests

- Aggressor side: buy and sell. Size in coins and USD, including contract size and multiplier prefixes.
- The same trade from the stream, REST and archive gives the same result, and duplicates are dropped.
- A restart with `after`, a reconnection, a list that skipped a trade, and a hole across an archive day boundary.

## Live check

Never use the user's database (`TAPELOG_DB` defaults to data/tapelog.db) or port 8377: the user's terminal may be running on them. Start a separate service from the repository root; archives are downloaded under its data folder. Prefer a new database file: a copy records every ticker the user records, on the same per-IP limits (Hyperliquid: 10 connections). Use a copy only when the test needs stored data:

```bash
DB=/path/outside/the/repo/tapelog-test.db
# Only for a copy: a consistent snapshot even while the user's terminal writes.
node -e "new (require('node:sqlite').DatabaseSync)('data/tapelog.db', { readOnly: true }).exec(\"VACUUM INTO '$DB'\")"
TAPELOG_DB="$DB" TAPELOG_PORT=8390 node apps/service/src/main.ts
```

Add a ticker with `curl -X POST -H 'Origin: http://127.0.0.1:8390' 'http://127.0.0.1:8390/api/markets?exchange=OKX&type=usdm&symbol=BTC-USDT-SWAP'`; changes need that Origin. A new database also records Binance USD-M BTCUSDT and ETHUSDT (`packages/engine/src/storage/migrations.ts`). `GET /api/status` shows the connection, errors and the stored intervals. Volume by minute: `SELECT minute, sum(buyUsd + sellUsd) FROM cells WHERE market = ? GROUP BY minute` on the test database. Also stop and start the service to check the restart, and stop only the process you started.

Exchange quirks must not leave the connector's folder.
