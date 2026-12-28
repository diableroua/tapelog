# Exchanges

Futures settled in USDT (Binance USD-M: also USDC; Hyperliquid: USDC), for Binance also spot and COIN-M. OKX, Bybit and Hyperliquid offer only their USDT (USDC) perpetuals, shown as USD-M. "Verified" means a live API response on the date given, 2026-12-20 where none is.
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
| Binance spot | `/api/v3/aggTrades`: 1000 records, weight 4 of 6000 per minute, about 2 years back | `data.binance.vision`, 21 MB |
| Binance USD-M | `/fapi/v1/aggTrades`: 1000 records, weight 20 of 2400 per minute, last 2 days only | `data.binance.vision`, 32 MB |
| Binance COIN-M | `/dapi/v1/aggTrades`: same as USD-M | `data.binance.vision`, 1.5 MB |
| OKX | `/api/v5/market/history-trades`: 100 records, 20 requests per 2 s, about 88 days back | `www.okx.com/cdn/okex/traderecords`, 22-35 MB |
| Bybit | `/v5/market/recent-trade`: last 1000 (19-60 s for BTC) | `public.bybit.com/trading`, 91 MB |
| Hyperliquid | `recentTrades`: last 10 | none: history exists only in our own recording |

On 2026-12-20, yesterday's archive was available on Binance, OKX and Bybit at 08:36 UTC; OKX and Bybit publication times are below. Bybit REST reaches back only seconds and Hyperliquid has no history. The terminal fills holes through REST alone, so what these two do not offer there exists only in our own recording. Archives are read only by the research, those of Binance.

Archive paths:

- `data.binance.vision/data/spot/daily/aggTrades/BTCUSDT/BTCUSDT-aggTrades-YYYY-MM-DD.zip`
- `data.binance.vision/data/futures/cm/daily/aggTrades/BTCUSD_PERP/BTCUSD_PERP-aggTrades-YYYY-MM-DD.zip`
- `data.binance.vision/data/futures/um/daily/aggTrades/BTCUSDT/BTCUSDT-aggTrades-YYYY-MM-DD.zip`
- `www.okx.com/cdn/okex/traderecords/trades/daily/YYYYMMDD/BTC-USDT-SWAP-trades-YYYY-MM-DD.zip`
- `public.bybit.com/trading/BTCUSDT/BTCUSDTYYYY-MM-DD.csv.gz`

## Names, units and connections (verified 2026-12-28)

- **Binance USD-M `exchangeInfo`:** `underlyingType` is one of `COIN`, `INDEX`, `EQUITY`, `COMMODITY`, `PREMARKET`, `KR_EQUITY`, `HK_EQUITY`, `CN_EQUITY`, `TW_EQUITY`, `FX`; only `COIN` is crypto. `contractType` is `PERPETUAL`, `TRADIFI_PERPETUAL`, `CURRENT_QUARTER` or `NEXT_QUARTER`.
- **Units differ between exchanges:** Binance has `1000PEPE`, `1000SHIB`, `1000BONK`, `1000FLOKI` and `1000SATS` where OKX has `PEPE`, `SHIB`, `BONK`, `FLOKI` and `SATS`. Binance has `TAG`, `TOSHI` and `TURBO` where Bybit has `1000TAG`, `1000TOSHI` and `1000TURBO`; Bybit has `10000SATS`. Hyperliquid has `1000NEIRO` (`kNEIRO`) where Binance and OKX have `NEIRO`.
- **A ticker can be listed without a price:** instruments and prices come in two answers (on Hyperliquid in two lists of one), so a trading ticker can miss in the prices, and a ticker that never traded has the price 0. The connectors list it with what is missing as null (an empty text too), never as zero and never left out. This follows from the form of the answers; how often it happens was not measured.
- **The same name can be another asset:** ON and BB on OKX and ON on Bybit (over 1000 times higher), QNT on OKX (59.1 against 113.27 on Binance). On Binance `CAT` is a stock (588 dollars) and `1000CAT` the coin. Prices of one coin can differ a lot too: INIT stood at 0.174 on Binance, 0.194 on Bybit and 0.240 on OKX.
- **One wrong ticker in a request for several:** OKX answers each ticker on its own, Bybit refuses the whole request and names the wrong topic, Binance confirms a symbol that does not exist.
- **Many connections at once:** 45 to Binance, 20 to OKX and 22 to Bybit were all accepted, twice, and ready within 2.7 s.
- **Limits (per the docs):** Binance futures 1024 streams a connection, 10 incoming messages a second, a connection is closed after 24 h. OKX 3 new connections a second and IP, 480 subscription requests an hour and connection. Bybit 21,000 characters of `args` a connection, 500 connections in 5 min. Hyperliquid 10 connections, 30 new ones a minute, 1000 subscriptions per IP.

## Quirks

- **Binance:** `m = true` means the aggressor sold. aggTrade merges trades by price and side over 100 ms (per the docs). Archive time is in ms. Trade ids are consecutive in the stream, REST and archive, so a jump means a gap. Minute volumes can differ from candles in neighbouring minutes because a merged trade can span the boundary; totals match. The archive had no missing ids for BTC and ETH from 2026-09-20 to 2026-11-21.
- **Binance spot:** archives have no header, time is in microseconds (REST and stream: milliseconds), and there is one more field at the end.
- **Binance COIN-M:** sizes are in contracts: $100 for BTC, $10 for the others (`contractSize` in `exchangeInfo`). The next quarter's contracts have no archives, so they are not offered.
- **Binance futures:** the first trade of a ticker has id 1, on spot id 0 (`aggTrades?fromId=0` of PREDICTUSDT, BYDBUSDT and POPMARTBUSDT, 2026-12-22). A missing archive alone does not prove that nothing was traded.
- **Binance spot:** `aggTrades?fromId=0` returned BTCUSDT trades of 2024-12-22, so REST reaches back about 2 years (2026-12-22).
- **Binance, quiet tickers:** minutes can pass without a trade, so the connection is checked by a second stream that sends every second, the same for every ticker: `btcusdt@markPrice@1s` on USD-M, `btcusd_perp@markPrice@1s` on COIN-M, `btcusdt@miniTicker` on spot.
- **OKX** (verified 2026-12-21):
  - `sz` is in contracts of `ctVal` coins of `ctValCcy` (BTC 0.01, ETH 0.1) in the stream, REST and archive. `side` is the taker side (per the docs). `source = 1` (enhanced liquidity orders, 0.5% of BTC rows) are ordinary trades in all three sources.
  - Trade ids of an instrument start at 1 and are consecutive in the stream, REST and archive. A new socket continues the same ids.
  - REST codes 50001, 50004, 50011, 50013 and 50026 (unavailable, timeout, rate limit, busy, system error) can come with status 200 and are tried again; 50011 holds requests back like a 429 (per the docs, not seen live).
  - Stream: one trade per message; trades can arrive before the subscription ack. Ping is the text `ping`, the reply is the text `pong`. A wrong instrument gets `{event: "error", code: "60018"}` and the socket stays open (checked again 2026-12-21), so the connector restarts it.
  - REST `history-trades`, newest first. With `type=1`, `after=id` returns ids below `id` (past the newest it returns the newest), and `before` alone returns the newest. With `type=2`, `after=ts` returns trades strictly before `ts`; `before` is refused (code 50039).
  - Archive days are UTC+8 days: the file named D covers 16:00 UTC of D-1 to 16:00 UTC of D. It appears about 23:15 UTC of D, 7 h after the day ends. CSV with CRLF, header `instrument_name,trade_id,side,price,size,created_time,source`, oldest first, no checksum file; a missing day is 404. A BTC day is 3.8 M rows, 226 MB unpacked; inflated and parsed as a stream it takes 140 MB of memory at peak, against 520 MB when unpacked whole (2026-12-21).
  - Tickers: `/public/instruments?instType=SWAP` (keep `state=live`, `settleCcy=USDT`, `ctType=linear`; `preopen` ones do not trade yet) and `/market/tickers?instType=SWAP`, where `volCcy24h` is in coins.
  - The 1-minute candles' `volCcyQuote` is the volume in USDT. Minute volumes from `trades-all`, REST and archives matched it exactly for BTC (13 live minutes and 4 h of history across archive-day boundaries).
- **Bybit** (verified 2026-12-21):
  - Linear USDT perpetuals: instruments-info `category=linear&limit=1000` with `contractType=LinearPerpetual`, `quoteCoin=USDT`, `status=Trading` (842 of 945). `nextPageCursor` comes URL-encoded and is `""` after the last page. `tickSize` is text with trailing zeros, `baseCoin` keeps prefixes like `1000BONK`, SHIB alone has the multiplier behind, `SHIB1000` of `SHIB1000USDT`, in the unit of Binance's `1000SHIB`, and the connector calls it that (2026-12-28), `launchTime` is ms as text. Price and 24 h volume in USDT: tickers `lastPrice`, `turnover24h`.
  - Stream: subscribe `{"op":"subscribe","args":["publicTrade.BTCUSDT"]}`, answer `{"success":true,"op":"subscribe",...}`. Trades `{topic, type:"snapshot", data:[{T, S, v, p, i, BT, RPI, seq}]}`: every execution separately, `S` the taker side, `v` in coins, `T` in ms, `i` a UUID, so only a reconnection shows a gap. The subscription sends no past trades. Ping `{"op":"ping"}`, answer `{"success":true,"ret_msg":"pong","op":"ping",...}`. An unknown topic gets `{"success":false,"ret_msg":"error:handler not found,topic:...","op":"subscribe"}` (2026-12-21).
  - REST retCodes 10000, 10006, 10016 and 10429 (timeout, too many visits, server error, frequency protection) are tried again; the rate limits 10006 and 10429 hold all requests back like a 429 (per the docs, not seen live).
  - REST `recent-trade?category=linear&symbol=BTCUSDT&limit=1000`: newest first, `execId` equals the stream's `i`, `time` its `T`; reversed, trades of one ms are in the stream's order. The oldest ms can be cut (12 of 80 fills). `seq` repeats, so it cannot show gaps. Every new connection starts with this list: a restart of 2.4 s was bridged without a hole.
  - Archive `public.bybit.com/trading/BTCUSDT/BTCUSDT2026-12-20.csv.gz`: a UTC day, 91 MB, 2.63M rows, oldest first, a gzip file of one member (8 checked), published around 01:10 UTC the next day, 404 before. Header `timestamp,symbol,side,size,price,tickDirection,trdMatchID,grossValue,homeNotional,foreignNotional,RPI`; `trdMatchID` is the stream's `i`. The time is seconds with up to 4 decimals and trailing zeros stripped (`1797724801.01`). Parsed as a stream it takes 5.5 s and 104 MB of memory. Loaded from archives, 7 whole days matched the daily candles' `turnover` exactly, and so did 12 recorded minutes.
  - Compared with the archive of 2026-12-21 (2026-12-22): 1,528,853 trades recorded live over 10 h (09:12-11:05 and 13:01-21:12 UTC, no reconnection) were all in the archive and the archive had none more in those windows: same ids, prices, sizes, sides and order within a ms, so per-minute volumes are equal. The archive time with the 4th decimal dropped equals the stream's `T` for every trade (the 4th decimal is spread evenly over 0-9, so rounding would have moved half of them). No block or RPI trade was seen live, and all 3.09M archive rows have RPI 0. The archive has no block-trade column, so block trades (`BT`, REST `isBlockTrade`) are kept as ordinary trades: history could not drop them.
  - Known limit: a hole that the latest 1000 trades do not reach back over is permanent at once. Its trades appear later only in the archive of the day, which the terminal does not read.
- **Hyperliquid** (verified 2026-12-21):
  - `side` is the aggressor side: `B` bought, `A` sold. Over 10 min, `B` trades were at or above the best ask 96.4% of the time and `A` at or below the best bid 93.5% (a 5-min run: 99.5% and 98.3%), compared with the last `bbo` before the trade.
  - Trades `{channel:"trades", data:[{coin, side, px, sz, time, hash, tid, users}]}`; `sz` in coins, `time` in ms. Times are ascending within a message and across messages; one message holds 1 to 469 fills.
  - `tid` is a number below 2^53 and is not ordered, so only a reconnection shows a gap. 17% of hashes are all zeros.
  - The subscription first sends the last 30 trades, and the first live message may repeat the last of them. For a busy BTC they reached back only 3-6 s (2026-12-21), so only a shorter reconnection or restart is bridged without a hole; a restart 0.4 s long was (6 min recorded, trades per minute equal to `candleSnapshot` `n`).
  - Ping `{"method":"ping"}`, answer `{"channel":"pong"}`.
  - A subscription is answered `{channel:"subscriptionResponse"}`, and a malformed request gets `{channel:"error", data:"..."}` (2026-12-21). An unknown coin got no answer at all on 2026-12-21, but on 2026-12-22 its subscription closed the connection at once, with every other subscription on it, so the connector subscribes only coins that `metaAndAssetCtxs` lists, and restarts the connection when an answer takes over 10 s. A delisted coin (`MATIC`) is listed and still answered with its snapshot. An unsubscription is answered with `method:"unsubscribe"`, one of a coin without a subscription with an error `Already unsubscribed` (2026-12-22).
  - REST: POST `https://api.hyperliquid.xyz/info`. `recentTrades` gives the last 10 trades, newest first, in the stream's shape; reversed, trades of one millisecond are in the stream's order (59 lists of 59). Info requests weigh 20 of 1200 per minute and IP (per the docs).
  - `metaAndAssetCtxs` lists every perpetual, all settled in USDC (235, 57 of them `isDelisted`), with `markPx` and the 24 h volume in dollars `dayNtlVlm`.
  - There is no fixed tick: a price has up to 5 significant figures and at most `6 - szDecimals` decimals, and whole prices are always allowed (per the docs; order books of 24 coins matched).
  - `kPEPE`-style names are priced per 1000 coins: `base` is `1000PEPE`, as on Binance and Bybit.
  - At most 10 WebSocket connections per IP (per the docs), so all coins share one connection. Each subscription on it gets its own answer and snapshot (BTC and ETH, 2026-12-22).
