import { expect, it } from 'vitest';
import { asPrinted, coinsOf, minuteOf, readMinute } from '../testing/minuteOracle.ts';
import { parseTrade, type RawTrade } from './rest.ts';

/** aggTrades of a REST answer: f and l are the first and last trade merged into one. */
type Row = RawTrade & { f: number; l: number };
type Kline = [
  number,
  string,
  string,
  string,
  string,
  string,
  number,
  string,
  number,
  string,
  string,
  string,
];

/**
 * BTCUSDT USD-M, 2026-12-23 09:47 UTC, the quietest minute of the hour before 10:24 UTC, from /fapi/v1/aggTrades;
 * the candle from /fapi/v1/klines. `before` is the trade before the minute.
 */
const { head, rows } = readMinute<{ minute: number; candle: Kline; before: Row }, Row>(
  new URL('fixtures/minute-BTCUSDT.jsonl', import.meta.url),
);
const [, open, high, low, close, volume, , quoteVolume, count, boughtVolume, boughtQuote] =
  head.candle;
const trades = rows.map((row) => parseTrade(row, null));

it('gives the volume, the volume bought and the prices of the 1-minute candle of a recorded USD-M minute', () => {
  const minute = minuteOf(trades, head.minute);
  expect(asPrinted(minute.buyUsd + minute.sellUsd, quoteVolume)).toBe(Number(quoteVolume));
  // The candle's taker buy volume: an aggressor that bought has m = false.
  expect(asPrinted(minute.buyUsd, boughtQuote)).toBe(Number(boughtQuote));
  const coins = coinsOf(trades, head.minute);
  expect(asPrinted(coins.all, volume)).toBe(Number(volume));
  expect(asPrinted(coins.bought, boughtVolume)).toBe(Number(boughtVolume));
  expect(minute.prices).toEqual([open, high, low, close].map(Number));
});

it('has every trade of the recorded minute, which together merge the trades the candle counts', () => {
  // Ids are consecutive (docs/exchanges.md), and the trade before the minute is in the minute before.
  expect(head.before.T).toBeLessThan(head.minute);
  expect(trades.map((trade) => trade.id)).toEqual(rows.map((_, i) => head.before.a + 1 + i));
  // The candle counts trades, aggTrades merge them: core sees one trade per aggTrade.
  expect(minuteOf(trades, head.minute).trades).toBe(rows.length);
  expect(rows.reduce((total, { f, l }) => total + l - f + 1, 0)).toBe(count);
});
