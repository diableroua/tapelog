import type { Trade } from '@tapelog/core';
import type { Hole } from '../types.ts';

/** A trade of an exchange that numbers the trades of a ticker one by one, so a jump in ids is a gap. */
export type SequentialTrade = Trade & { id: number };

const missing = (from: number, to: number) => new Error(`Missing trades ${from}–${to}`);

/**
 * The trades of a hole from REST, checking that ids follow one another. `tradesFrom` gives some of the trades from an
 * id on, oldest first.
 */
export async function* loadHole(
  { after, before }: Hole,
  tradesFrom: (id: number) => Promise<SequentialTrade[]>,
): AsyncGenerator<SequentialTrade[]> {
  const endId = before.id as number;
  let nextId = (after.id as number) + 1;
  while (nextId < endId) {
    const trades: SequentialTrade[] = [];
    for (const trade of await tradesFrom(nextId)) {
      if (trade.id >= endId) break;
      if (trade.id !== nextId) throw missing(nextId, trade.id - 1);
      trades.push(trade);
      nextId++;
    }
    if (!trades.length) throw missing(nextId, endId - 1);
    yield trades;
  }
}
