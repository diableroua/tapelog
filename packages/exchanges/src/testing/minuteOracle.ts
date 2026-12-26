import { readFileSync } from 'node:fs';
import { Aggregator, MINUTE, type Trade } from '@tapelog/core';

/**
 * For tests: a minute recorded from an exchange, as JSON lines. The first line says where it was recorded and when
 * the recording session started (`sessionStart`, before the minute when a stream was open ahead of it), and holds the
 * exchange's 1-minute candle; every other line is one raw row of the exchange's own format.
 */
export function readMinute<Head, Row>(url: URL): { head: Head; rows: Row[] } {
  const [head, ...rows] = readFileSync(url, 'utf8').trim().split('\n');
  return { head: JSON.parse(head!) as Head, rows: rows.map((row) => JSON.parse(row) as Row) };
}

/** For tests: what core's minute cells and second bars make of the trades of one minute, in the order given. */
export function minuteOf(trades: Trade[], minute: number) {
  const aggregator = new Aggregator(1);
  for (const trade of trades) aggregator.push(trade);
  const { bars, cells } = aggregator.drain();
  const own = cells.filter((cell) => cell.minute === minute);
  const seconds = bars
    .filter((bar) => bar.ts >= minute && bar.ts < minute + MINUTE)
    .sort((a, b) => a.ts - b.ts);
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
  return {
    buyUsd: sum(own.map((cell) => cell.buyUsd)),
    sellUsd: sum(own.map((cell) => cell.sellUsd)),
    trades: sum(own.map((cell) => cell.trades)),
    prices: [
      seconds[0]!.open,
      Math.max(...seconds.map((bar) => bar.high)),
      Math.min(...seconds.map((bar) => bar.low)),
      seconds.at(-1)!.close,
    ],
  };
}

/** The coins of the trades of one minute, all of them and those an aggressor bought. */
export function coinsOf(trades: Trade[], minute: number) {
  const own = trades.filter((trade) => trade.ts >= minute && trade.ts < minute + MINUTE);
  const sum = (list: Trade[]) => list.reduce((total, trade) => total + trade.qty, 0);
  return { all: sum(own), bought: sum(own.filter((trade) => trade.side === 1)) };
}

/**
 * A sum rounded to the decimals the candle prints it with. Sums of decimal sizes in binary floats are off by about
 * 1e-10; the smallest trade of each fixture moves the sum far more than the last printed decimal.
 */
export const asPrinted = (value: number, printed: string) =>
  Number(value.toFixed(printed.split('.')[1]?.length ?? 0));
