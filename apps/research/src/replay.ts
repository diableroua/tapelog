import { DAY, isoDay, type Trade } from '@tapelog/core';
import { BinanceExchange } from '@tapelog/exchanges';
import { archiveFolder } from '@tapelog/exchanges/node';

const exchange = new BinanceExchange('usdm', archiveFolder('data/binance'));

export const fixed = (value: number) => value.toFixed(2);
export const groupBy = <T>(items: T[], key: (item: T) => string) =>
  Object.entries(Object.groupBy(items, key)) as [string, T[]][];

/** Passes all trades of [fromTs, endTs) to onTrade and returns their count and missing ids. */
export async function replay(
  symbol: string,
  fromTs: number,
  endTs: number,
  onTrade: (trade: Trade) => void,
) {
  const days = Array.from({ length: (endTs - fromTs) / DAY }, (_, i) => isoDay(fromTs + i * DAY));
  const load = (i: number) => {
    const day = days[i];
    const result =
      day === undefined ? undefined : exchange.readDay({ symbol, contractSize: null }, day);
    result?.catch(() => {}); // the await below handles the error
    return result;
  };
  let trades = 0;
  let missing = 0;
  let lastId: number | undefined;
  let next = load(0);
  for (let i = 0; i < days.length; i++) {
    const current = await next!;
    if (!current) throw new Error(`No archive for ${symbol} ${days[i]}`);
    next = load(i + 1);
    for await (const batch of current) {
      for (const trade of batch) {
        trades++;
        const id = Number(trade.id);
        if (lastId !== undefined && id !== lastId + 1) missing += Math.abs(id - lastId - 1);
        lastId = id;
        onTrade(trade);
      }
    }
    if (process.stderr.isTTY) process.stderr.write(`\r${symbol} ${days[i]}`);
  }
  return { trades, missing };
}
