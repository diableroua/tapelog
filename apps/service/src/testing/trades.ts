import { DAY, random, type Trade } from '@tapelog/core';

/** Bursts of trades a few seconds apart, with ids from 1000. */
export function makeTrades(days: number): Trade[] {
  const next = random(5);
  const result: Trade[] = [];
  let ts = 0;
  let price = 50_000;
  while (ts < days * DAY) {
    ts += 1000 + Math.floor(next() * 8000);
    const side = next() > 0.5 ? 1 : -1;
    for (let i = Math.floor(next() * 4); i >= 0; i--) {
      ts += Math.floor(next() * 30);
      price += (side * Math.round(next() * 40)) / 10 - (price - 50_000) / 2000;
      price = Math.round(price * 10) / 10;
      result.push({ id: 1000 + result.length, ts, price, qty: next() ** 6 * 5, side });
    }
  }
  return result;
}

/**
 * Index of the first trade of a burst at least 3 min after trades[index - 1], so that dropping the trades between
 * leaves a short hole. Throws when that pause is longer than 5 min.
 */
export function afterShortPause(trades: Trade[], index: number): number {
  const lastTs = trades[index - 1]!.ts;
  const next = trades.findIndex(
    (t, i) => t.ts > lastTs + 180_000 && t.ts - trades[i - 1]!.ts > 500,
  );
  if (trades[next]!.ts - lastTs > 300_000) throw new Error('The pause is longer than 5 min');
  return next;
}
