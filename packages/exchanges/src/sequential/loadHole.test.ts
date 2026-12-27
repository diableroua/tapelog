import { DAY, MINUTE } from '@tapelog/core';
import { expect, it } from 'vitest';
import { loadHole, type SequentialTrade } from './loadHole.ts';

/** One trade a minute from 23:30 of day 0 to 00:30 of day 1, id 100 and on. */
const all: SequentialTrade[] = Array.from({ length: 61 }, (_, i) => ({
  id: 100 + i,
  ts: DAY - 30 * MINUTE + i * MINUTE,
  price: 1,
  qty: 1,
  side: 1,
}));
const hole = (after: number, before: number) => ({ after: all[after]!, before: all[before]! });

/** REST that has the given trades and gives up to 25 of them at once. */
function setup(trades = all) {
  const asked: number[] = [];
  const tradesFrom = async (id: number) => {
    asked.push(id);
    return trades.filter((trade) => trade.id >= id).slice(0, 25);
  };
  return { asked, tradesFrom };
}
const without = (...ids: number[]) => all.filter(({ id }) => !ids.includes(id));

/** Loads the hole until its end or an error, and gives the ids that came. */
async function load(...args: Parameters<typeof loadHole>) {
  const ids: number[] = [];
  let error: unknown;
  try {
    for await (const batch of loadHole(...args)) ids.push(...batch.map(({ id }) => id));
  } catch (reason) {
    error = reason;
  }
  return { ids, error };
}
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

it('asks REST for every trade of a hole across midnight', async () => {
  const { asked, tradesFrom } = setup();
  expect(await load(hole(0, 60), tradesFrom)).toEqual({ ids: range(101, 159), error: undefined });
  expect(asked).toEqual([101, 126, 151]);
});

it('throws when an id is missing', async () => {
  // In the middle of an answer, and at the start of one.
  for (const id of [130, 126]) {
    const { ids, error } = await load(hole(0, 60), setup(without(id)).tradesFrom);
    expect(ids).toEqual(range(101, 125));
    expect(error).toMatchObject({ message: `Missing trades ${id}–${id}` });
  }
});

it('throws when the last trades of the hole are missing, after giving those before them', async () => {
  // REST goes on after the hole, or has not reached its end yet.
  for (const trades of [without(108, 109), all.slice(0, 8)]) {
    const { ids, error } = await load(hole(0, 10), setup(trades).tradesFrom);
    expect(ids).toEqual(range(101, 107));
    expect(error).toMatchObject({ message: 'Missing trades 108–109' });
  }
});

it('asks for nothing when the ends follow one another', async () => {
  const { asked, tradesFrom } = setup();
  expect(await load(hole(5, 6), tradesFrom)).toEqual({ ids: [], error: undefined });
  expect(asked).toEqual([]);
});
