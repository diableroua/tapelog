# Exchanges

USDT perpetuals (Hyperliquid: USDC). "Verified" means a live API response on 2026-12-20.
Public data needs no keys.

## Trade streams (verified)

| Exchange | Address | Subscription |
|---|---|---|
| Binance | `wss://fstream.binance.com/market/stream?streams=btcusdt@aggTrade` | in the address |
| OKX | `wss://ws.okx.com:8443/ws/v5/public` | `trades`, `BTC-USDT-SWAP` |
| Bybit | `wss://stream.bybit.com/v5/public/linear` | `publicTrade.BTCUSDT` |
| Hyperliquid | `wss://api.hyperliquid.xyz/ws` | `trades`, `BTC` |

OKX warns that port 8443 will be retired soon: move to 443, address not verified yet.

## History (verified)

| Exchange | REST | Daily archive, BTC |
|---|---|---|
| Binance | `/fapi/v1/aggTrades`: 1000 records, weight 20 of 2400 per minute | `data.binance.vision`, 32 MB |
| OKX | `/api/v5/market/history-trades`: 100 records | `www.okx.com/cdn/okex/traderecords`, 35 MB |
| Bybit | `/v5/market/recent-trade`: last 1000 (~75 s) | `public.bybit.com/trading`, 143 MB |
| Hyperliquid | `recentTrades`: last 10 | not checked |

Yesterday's archive was available on three exchanges at 08:36 UTC. For Bybit and Hyperliquid, the current day exists only in our own recording.

Archive paths:

- `data.binance.vision/data/futures/um/daily/aggTrades/BTCUSDT/BTCUSDT-aggTrades-YYYY-MM-DD.zip`
- `www.okx.com/cdn/okex/traderecords/trades/daily/YYYYMMDD/BTC-USDT-SWAP-trades-YYYY-MM-DD.zip`
- `public.bybit.com/trading/BTCUSDT/BTCUSDTYYYY-MM-DD.csv.gz`

## Quirks

- **Binance:** `m = true` means the aggressor sold. aggTrade merges trades by price and side over 100 ms (per the docs). Archive time is in ms. Trade ids are consecutive in the stream, REST and archive, so a jump means a gap. Minute volumes can differ from candles in neighbouring minutes because a merged trade can span the boundary; totals match. The archive had no missing ids for BTC and ETH from 2026-09-20 to 2026-11-21.
- **OKX:** `sz` is in contracts, `ctVal = 0.01` for BTC. `side` is the taker side (per the docs).
- **Bybit:** every execution is separate, `S` is the taker side (per the docs). Has `BT` (block trade) and `RPI` flags.
- **Hyperliquid:** `side` is `B` or `A`. Whether it is the aggressor side still needs checking.
