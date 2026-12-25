import { expect, it } from 'vitest';
import { asPrinted, coinsOf, minuteOf, readMinute } from '../testing/minuteOracle.ts';
import { restTrades, type RawRestTrade } from './trades.ts';

type Kline = [string, string, string, string, string, string, string];

/**
 * BTCUSDT linear, 2026-12-23 10:25 UTC. recent-trade keeps only the last 1000 trades, so it was asked every 3 s from
 * 5 s before the minute to 3 s after it; every list reached back past the newest trade of the one before, the first
 * 86 s before the minute, the last 1.8 s after it. Trades of the minute newest first, as REST lists them; the candle
 * from /v5/market/kline.
 */
const { head, rows } = readMinute<{ minute: number; candle: Kline }, RawRestTrade>(
  new URL('fixtures/minute-BTCUSDT.jsonl', import.meta.url),
);
const [, open, high, low, close, volume, turnover] = head.candle;

it('gives the volume in coins and dollars and the prices of the 1-minute candle of a recorded minute', () => {
  const trades = restTrades(rows);
  const minute = minuteOf(trades, head.minute);
  expect(minute.trades).toBe(rows.length);
  expect(asPrinted(coinsOf(trades, head.minute).all, volume)).toBe(Number(volume));
  expect(asPrinted(minute.buyUsd + minute.sellUsd, turnover)).toBe(Number(turnover));
  expect(minute.prices).toEqual([open, high, low, close].map(Number));
});
