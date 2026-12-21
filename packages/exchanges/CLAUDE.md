# Exchanges

Everything that differs between exchanges: addresses, limits, formats, units of size, gaps in ids. API facts: `docs/exchanges.md`. Adding an exchange: the `exchange-connector` skill.

## Where to look

- What a connector must do: `src/types.ts`
- Shared by all connectors: reconnecting, subscribing and pings in `openSocket.ts`, request rate in `RateLimiter.ts`, archive files in `archive/`
- Consecutive ids (Binance, OKX): choice between archive and REST and the check for missing trades in `sequential/loadHole.ts`
- Unordered ids (Bybit, Hyperliquid): duplicates and `isNext` in `RecentIds.ts`, holes in `HoleCursor.ts`
- Binance addresses, limits and REST depth by market type: `binance/endpoints.ts`
- Which tickers are offered: `binance/tickers.ts`, `okx/tickers.ts`
- Formats: `binance/rest.ts` (also used for the stream), `binance/archive/`, `okx/trades.ts` (all three OKX sources)
- OKX addresses, archive days and REST depth: `okx/OkxExchange.ts`, REST paging: `okx/rest.ts`

## Rules

- Nothing outside a connector knows about its formats, ids or limits.
- The same trade gives the same result from the stream, REST and archive: size in coins, time in ms, aggressor side.
- `loadHole` gives every trade of the hole in order or throws. Never skip missing data silently.
- `isNext` is true only when it is certain that no trade was missed. With unordered ids only a reconnection shows a gap, so a hole is loaded after every one.

## Not visible from the code

- A missing archive does not prove that nothing was traded.
- A quiet ticker can be silent for minutes, so a connector needs a message that always comes: `openSocket` reconnects after 15 s of silence.
- Binance futures REST goes back 2 days. Older holes, however short, come from archives.
- OKX REST gives 100 trades a request: about 750 trades a second, so a day of BTC takes over an hour. Archive days end at 16:00 UTC and appear about 7 h later, so up to 31 h come through REST.
- All requests of one connector share one rate limit, and the limit counts per IP: a second running copy uses it too.
- Spot and futures share symbols, so each market type needs its own archive folder.

## After a change

`pnpm test`, then compare volumes with the exchange's 1-minute candles. Totals must match; with Binance futures, neighbouring minutes can differ a little.
