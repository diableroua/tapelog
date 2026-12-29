# Exchanges

Everything that differs between exchanges: addresses, limits, formats, units of size, gaps in ids. API facts: `docs/exchanges.md`. Adding an exchange: the `exchange-connector` skill.

## Where to look

- What a connector must do: `src/types.ts`. One connector per exchange, for its futures quoted in dollars or dollar stablecoins, named by its exchange alone
- Shared by all connectors: reconnecting, subscribing, pings, a restart when a handler throws and the log of outages (one line at the start, one at the end) in `openSocket.ts`, request rate in `RateLimiter.ts`, retries in `fetchJson.ts` and `retry.ts`, Binance's daily archives in `archive/` (two read at once per process). Only the research reads them, through `BinanceExchange.readDay`, and they are kept. Where their files are kept is given by who creates the connector (`archive/ArchiveFiles.ts`): in Node a folder, `node/archiveFolder.ts`, imported from `@tapelog/exchanges/node`
- Consecutive ids (Binance, OKX): holes and the check for missing trades in `sequential/loadHole.ts`, live trades in `sequential/passNew.ts`
- Unordered ids (Bybit, Hyperliquid): duplicates and `isNext` in `RecentIds.ts`, holes from a list of latest trades in `tradesOfHole.ts`
- Addresses and limits: `binance/endpoints.ts`, `okx/OkxExchange.ts` with paging in `okx/rest.ts`, `bybit/rest.ts`, `hyperliquid/info.ts`
- Which tickers are offered: `binance/tickers.ts`, `okx/tickers.ts`, `bybit/tickers.ts`, `hyperliquid/tickers.ts` (also the tick rule). A trading ticker whose price or turnover the answer lacks is listed with null, read by `readNumber.ts`: left out, it would count as delisted
- Formats: `binance/rest.ts` (also used for the stream), `binance/archive/`, `okx/trades.ts`, `bybit/trades.ts`, `hyperliquid/trades.ts`

## Rules

- No Node API outside tests, `testing/`, `fixtures/` and `node/`: `tsconfig.browser.json` and ESLint check it.
- Nothing outside a connector knows about its formats, ids or limits.
- `base` is the priced unit with any multiplier prefix (`Ticker` in `packages/contracts/src/markets.ts`): the same base must mean the same priced unit everywhere, so a connector normalizes names like `kPEPE` and `SHIB1000`. `contractSize` is read only by its own connector.
- The same trade gives the same result from the stream, REST and, on Binance, the archive: size in coins, time in ms, aggressor side.
- `loadHole` gives every trade of the hole in order, from REST alone, or throws. Never skip missing data silently. When the exchange does not offer the trades by its own rules (Bybit, Hyperliquid), it throws a `HistoryLimit` (`src/HistoryLimit.ts`), whose `limit` has no values that change between attempts: the service logs it once, without a stack. Anything unexpected stays a plain error.
- `isNext` is true only when it is certain that no trade was missed. With unordered ids only a reconnection shows a gap, so a hole is loaded after every one, unless the list of latest trades the connection starts with reaches back past the last trade (`RecentIds.snapshot`). Trades that such a list has before the last one and that never came, and trades that come late on the connection with no passed trade in their millisecond, are reported once through `onMissed`: the service cuts its stored data there and loads them as a hole.
- A stream starts after the last stored trade (`openStream`'s `after`): past trades it brings must not be passed again.
- Handle pongs before `JSON.parse`: some exchanges answer a ping with plain text.

## Not visible from the code

- A quiet ticker can be silent for minutes, so a connector needs a message that always comes: `openSocket` reconnects after 15 s of silence.
- Binance futures REST goes back 2 days, enough for the holes the service asks for: of at most 1 h, until 24 h after their end.
- OKX REST gives 100 trades a request: about 750 trades a second.
- Bybit sends no past trades on subscribe, so every connection starts with the last 1000 trades from REST (`bybit/BybitExchange.ts`); they reach back 20-60 s for BTC. A hole that they do not reach is a `HistoryLimit`, which the service never tries again; a list that is empty, ends before the hole does, or reaches back past its start without the trade there is wrong or late and an ordinary error (on Hyperliquid too).
- Hyperliquid keeps only the last 10 trades: its holes are almost never filled and become permanent at the first attempt (`packages/engine/src/feed/HoleLoader.ts`). Only its subscription snapshot of the last 30 trades bridges a reconnection or restart, and for BTC it reaches back only seconds. All coins share one WebSocket (`hyperliquid/TradeSocket.ts`): 10 are allowed per IP. An unknown coin can close it, so only listed coins are subscribed; one that is not stays not connected and is checked every minute.
- All requests of one connector share one rate limit, and the limit counts per IP: a second running copy uses it too.

## After a change

`pnpm test`, then compare volumes with the exchange's 1-minute candles. Totals must match; with Binance futures, neighbouring minutes can differ a little.
