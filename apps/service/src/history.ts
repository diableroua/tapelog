import type { Trade } from '@tapelog/core';
import { readDay } from './binance-archive.ts';

export const DAY = 86_400_000;
export const FEE_BPS = 5;
export const isoDay = (ts: number) => new Date(ts).toISOString().slice(0, 10);
export const fixed = (value: number) => value.toFixed(2);
export const groupBy = <T>(items: T[], key: (item: T) => string) =>
  Object.entries(Object.groupBy(items, key)) as [string, T[]][];

/** Passes all trades of [fromTs, endTs) to onTrade and returns their count and missing ids. */
export async function replay(symbol: string, fromTs: number, endTs: number, onTrade: (trade: Trade) => void) {
  const days = Array.from({ length: (endTs - fromTs) / DAY }, (_, i) => isoDay(fromTs + i * DAY));
  const load = (i: number) => {
    const day = days[i];
    const result = day === undefined ? undefined : readDay(symbol, day);
    result?.catch(() => {}); // the await below handles the error
    return result;
  };
  let trades = 0;
  let missing = 0;
  let lastId: number | undefined;
  let next = load(0);
  for (let i = 0; i < days.length; i++) {
    const current = await next!;
    next = load(i + 1);
    for (const trade of current) {
      trades++;
      if (lastId !== undefined && trade.id !== lastId + 1) missing += Math.abs(trade.id - lastId - 1);
      lastId = trade.id;
      onTrade(trade);
    }
    if (process.stderr.isTTY) process.stderr.write(`\r${symbol} ${days[i]}`);
  }
  return { trades, missing };
}
