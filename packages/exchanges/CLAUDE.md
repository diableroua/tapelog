# Exchanges

Everything that differs between exchanges: addresses, limits, formats, units of size, gaps in ids. API facts: `docs/exchanges.md`. Adding an exchange: the `exchange-connector` skill.

## Where to look

- What a connector must do: `src/types.ts`
- Shared by all connectors: reconnecting, subscribing, pings, a restart when a handler throws and the log of outages (one line at the start, one at the end) in `openSocket.ts`, request rate in `RateLimiter.ts`, retries in `fetchJson.ts` and `retry.ts`, archives in `archive/` (two read at once per process, Bybit and OKX days kept 9 days, Binance's kept for research). Where their files are kept is given by who creates the connector (`archive/ArchiveFiles.ts`): in Node a folder, `node/archiveFolder.ts`, imported from `@tapelog/exchanges/node`
- Consecutive ids (Binance, OKX): choice between archive and REST and the check for missing trades in `sequential/loadHole.ts`, live trades in `sequential/passNew.ts`
- Unordered ids (Bybit, Hyperliquid): duplicates and `isNext` in `RecentIds.ts`, holes in `HoleCursor.ts`
- Addresses, limits and REST depth: `binance/endpoints.ts` (by market type), `okx/OkxExchange.ts` (also archive days) with paging in `okx/rest.ts` and archives in `okx/archive.ts`, `bybit/rest.ts`, `hyperliquid/info.ts`
- Which tickers are offered: `binance/tickers.ts`, `okx/tickers.ts`, `bybit/tickers.ts`, `hyperliquid/tickers.ts` (also the tick rule)
- Formats: `binance/rest.ts` (also used for the stream), `binance/archive/`, `okx/trades.ts` (all three OKX sources), `bybit/trades.ts`, `bybit/archive.ts`, `hyperliquid/trades.ts`

## Rules

- No Node API outside tests, `testing/`, `fixtures/` and `node/`: `tsconfig.browser.json` and ESLint check it.
- Nothing outside a connector knows about its formats, ids or limits.
- `base` is the priced unit with any multiplier prefix (`Ticker` in `packages/contracts/src/markets.ts`): the same base must mean the same price everywhere, so a connector normalizes names like `kPEPE`. `contractSize` is read only by its own connector.
- The same trade gives the same result from the stream, REST and archive: size in coins, time in ms, aggressor side.
- `loadHole` gives every trade of the hole in order or throws. Never skip missing data silently. When the exchange does not offer the trades by its own rules (Bybit, Hyperliquid), it throws a `HistoryLimit` (`src/HistoryLimit.ts`), whose `limit` has no values that change between attempts: the service logs it once, without a stack. Anything unexpected stays a plain error.
- `isNext` is true only when it is certain that no trade was missed. With unordered ids only a reconnection shows a gap, so a hole is loaded after every one, unless the list of latest trades the connection starts with reaches back past the last trade (`RecentIds.snapshot`). Trades that such a list has before the last one and that never came, and trades that come late on the connection with no passed trade in their millisecond, are reported once through `onMissed`: the service cuts its stored data there and loads them as a hole.
- A stream starts after the last stored trade (`openStream`'s `after`): past trades it brings must not be passed again.
- Handle pongs before `JSON.parse`: some exchanges answer a ping with plain text.

## Not visible from the code

- A missing archive does not prove that nothing was traded.
- A quiet ticker can be silent for minutes, so a connector needs a message that always comes: `openSocket` reconnects after 15 s of silence.
- Binance futures REST goes back 2 days. Older holes, however short, come from archives.
- OKX REST gives 100 trades a request: about 750 trades a second, so a day of BTC takes over an hour. Archive days end at 16:00 UTC and appear about 7 h later, so up to 31 h come through REST.
- Bybit sends no past trades on subscribe, so every connection starts with the last 1000 trades from REST (`bybit/BybitExchange.ts`); they reach back 20-60 s for BTC. A day's archive (91 MB) appears around 01:10 UTC the next day. A hole that needs a day without its archive yet is a `HistoryLimit`, which the service never tries again; a list of latest trades that is empty or ends before the hole does is late and an ordinary error. Archives are read as a stream, cut where a millisecond ends (`bybit/ArchiveDays.ts`). `DecompressionStream` refuses a gzip file of several members or with zeros after its end, which `createGunzip` read: no archive seen so far is like that (8 checked), and one that is would fail at every attempt.
- Hyperliquid keeps only the last 10 trades: its holes are almost never filled and become permanent at the first attempt (`packages/engine/src/feed/HoleLoader.ts`). Only its subscription snapshot of the last 30 trades bridges a reconnection or restart, and for BTC it reaches back only seconds. All coins share one WebSocket (`hyperliquid/TradeSocket.ts`): 10 are allowed per IP. An unknown coin can close it, so only listed coins are subscribed; one that is not stays not connected and is checked every minute.
- All requests of one connector share one rate limit, and the limit counts per IP: a second running copy uses it too.
- Spot and futures share symbols, so each market type needs its own archive folder.

## After a change

`pnpm test`, then compare volumes with the exchange's 1-minute candles. Totals must match; with Binance futures, neighbouring minutes can differ a little.
