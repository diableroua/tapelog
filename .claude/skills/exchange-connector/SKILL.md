---
name: exchange-connector
description: Add or fix a Tapelog exchange connector (trade stream, REST, archive). Use when connecting a new exchange, when an exchange API changes, or when data has gaps or duplicates.
---

1. Read `docs/exchanges.md`. Check anything unverified against the live API and update the file with the date.
2. Save small samples of real responses (stream, REST, archive) as test fixtures.
3. Implement `Exchange` from `packages/exchanges/src/types.ts` in a folder of its own, like `binance`. Share `openSocket` and `RateLimiter`. Tests first, then code:
   - aggressor side: buy and sell;
   - size in coin and USD, including contract size;
   - time in ms, id for removing duplicates;
   - the same trade from the stream, REST and archive gives the same result.
4. Connection: ping by the exchange's rules, reconnect with growing random delay, recreate when silent.
5. After a disconnect, fill the gap through REST. If the exchange does not allow it, record the gap interval.
6. Run for 10 minutes and compare volume with the exchange's 1-minute candles. Explain or fix any difference.

Exchange quirks must not leave the connector's folder.
