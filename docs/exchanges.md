# Exchanges

Perpetuals settled in USDT (Hyperliquid: USDC), for Binance also spot and COIN-M. "Verified" means a live API response on 2026-12-20.
Public data needs no keys.

## Trade streams (verified)

| Exchange | Address | Subscription |
|---|---|---|
| Binance spot | `wss://stream.binance.com:9443/stream?streams=btcusdt@aggTrade` | in the address |
| Binance COIN-M | `wss://dstream.binance.com/market/stream?streams=btcusd_perp@aggTrade` | in the address |
| Binance USD-M | `wss://fstream.binance.com/market/stream?streams=btcusdt@aggTrade` | in the address |
| OKX | `wss://ws.okx.com:443/ws/v5/business` | `trades-all`, `BTC-USDT-SWAP` |
| Bybit | `wss://stream.bybit.com/v5/public/linear` | `publicTrade.BTCUSDT` |
| Hyperliquid | `wss://api.hyperliquid.xyz/ws` | `trades`, `BTC` |

OKX: port 443 verified on 2026-12-21. The public `trades` channel merges fills; `trades-all` sends every fill.

## History (verified)

| Exchange | REST | Daily archive, BTC |
|---|---|---|
| Binance spot | `/api/v3/aggTrades`: 1000 records, weight 4 of 6000 per minute, any age | `data.binance.vision`, 21 MB |
| Binance USD-M | `/fapi/v1/aggTrades`: 1000 records, weight 20 of 2400 per minute, last 2 days only | `data.binance.vision`, 32 MB |
| Binance COIN-M | `/dapi/v1/aggTrades`: same as USD-M | `data.binance.vision`, 1.5 MB |
| OKX | `/api/v5/market/history-trades`: 100 records, 20 requests per 2 s, about 88 days back | `www.okx.com/cdn/okex/traderecords`, 22-35 MB |
| Bybit | `/v5/market/recent-trade`: last 1000 (~75 s) | `public.bybit.com/trading`, 143 MB |
| Hyperliquid | `recentTrades`: last 10 | not checked |

Yesterday's archive was available on three exchanges at 08:36 UTC. For Bybit and Hyperliquid, the current day exists only in our own recording.

Archive paths:

- `data.binance.vision/data/spot/daily/aggTrades/BTCUSDT/BTCUSDT-aggTrades-YYYY-MM-DD.zip`
- `data.binance.vision/data/futures/cm/daily/aggTrades/BTCUSD_PERP/BTCUSD_PERP-aggTrades-YYYY-MM-DD.zip`
- `data.binance.vision/data/futures/um/daily/aggTrades/BTCUSDT/BTCUSDT-aggTrades-YYYY-MM-DD.zip`
- `www.okx.com/cdn/okex/traderecords/trades/daily/YYYYMMDD/BTC-USDT-SWAP-trades-YYYY-MM-DD.zip`
- `public.bybit.com/trading/BTCUSDT/BTCUSDTYYYY-MM-DD.csv.gz`

## Quirks

- **Binance:** `m = true` means the aggressor sold. aggTrade merges trades by price and side over 100 ms (per the docs). Archive time is in ms. Trade ids are consecutive in the stream, REST and archive, so a jump means a gap. Minute volumes can differ from candles in neighbouring minutes because a merged trade can span the boundary; totals match. The archive had no missing ids for BTC and ETH from 2026-09-20 to 2026-11-21.
- **Binance spot:** archives have no header, time is in microseconds (REST and stream: milliseconds), and there is one more field at the end.
- **Binance COIN-M:** sizes are in contracts: $100 for BTC, $10 for the others (`contractSize` in `exchangeInfo`). The next quarter's contracts have no archives, so they are not offered.
- **Binance futures:** the first trade of a ticker has id 1. A missing archive alone does not prove that nothing was traded.
- **Binance, quiet tickers:** minutes can pass without a trade, so the connection is checked by a second stream that sends every second (`btcusdt@markPrice@1s`, spot: `btcusdt@miniTicker`).
- **OKX** (verified 2026-12-21):
  - `sz` is in contracts of `ctVal` coins of `ctValCcy` (BTC 0.01, ETH 0.1) in the stream, REST and archive. `side` is the taker side (per the docs). `source = 1` (enhanced liquidity orders, 0.5% of BTC rows) are ordinary trades in all three sources.
  - Trade ids of an instrument start at 1 and are consecutive in the stream, REST and archive. A new socket continues the same ids.
  - Stream: one trade per message; trades can arrive before the subscription ack. Ping is the text `ping`, the reply is the text `pong`. A wrong instrument gets `{event: "error", code: "60018"}` and the socket stays open.
  - REST `history-trades`, newest first. With `type=1`, `after=id` returns ids below `id` (past the newest it returns the newest), and `before` alone returns the newest. With `type=2`, `after=ts` returns trades strictly before `ts`; `before` is refused (code 50039).
  - Archive days are UTC+8 days: the file named D covers 16:00 UTC of D-1 to 16:00 UTC of D. It appears about 23:15 UTC of D, 7 h after the day ends. CSV with CRLF, header `instrument_name,trade_id,side,price,size,created_time,source`, oldest first, no checksum file; a missing day is 404. A BTC day is 3.8 M rows, 226 MB unpacked.
  - Tickers: `/public/instruments?instType=SWAP` (keep `state=live`, `settleCcy=USDT`, `ctType=linear`; `preopen` ones do not trade yet) and `/market/tickers?instType=SWAP`, where `volCcy24h` is in coins.
  - The 1-minute candles' `volCcyQuote` is the volume in USDT. Minute volumes from `trades-all`, REST and archives matched it exactly for BTC (13 live minutes and 4 h of history across archive-day boundaries).
- **Bybit:** every execution is separate, `S` is the taker side (per the docs). Has `BT` (block trade) and `RPI` flags.
- **Hyperliquid:** `side` is `B` or `A`. Whether it is the aggressor side still needs checking.
