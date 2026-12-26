import { expect, it } from 'vitest';
import { asPrinted, coinsOf, minuteOf, readMinute } from '../testing/minuteOracle.ts';
import { readMessage } from './trades.ts';

interface Candle {
  t: number;
  o: string;
  h: string;
  l: string;
  c: string;
  v: string;
  n: number;
}

/**
 * BTC, 2026-12-23 10:25 UTC. recentTrades keeps only 10 trades, so the minute comes from the stream's trades
 * messages, the socket open from 62 s before the minute to 8 s after it (fields hash and users removed). The
 * candle from candleSnapshot.
 */
const { head, rows } = readMinute<{ minute: number; candle: Candle }, object>(
  new URL('fixtures/minute-BTC.jsonl', import.meta.url),
);
const { o, h, l, c, v, n } = head.candle;

it('gives the trade count, the volume and the prices of the 1-minute candle of a recorded minute', () => {
  const trades = rows.flatMap((message) => readMessage(JSON.stringify(message)).trades);
  const minute = minuteOf(trades, head.minute);
  expect(minute.trades).toBe(n);
  expect(asPrinted(coinsOf(trades, head.minute).all, v)).toBe(Number(v));
  expect(minute.prices).toEqual([o, h, l, c].map(Number));
});
