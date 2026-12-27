import type { Mark } from '@tapelog/contracts';
import { toBps } from '@tapelog/core';
import { expect, it } from 'vitest';
import { openMemory } from '../testing/openMemory.ts';
import { marksView } from './marksView.ts';

/** What ticker 0 shows when the given moves are kept. It is the only ticker in the database. */
function viewOf(kept: Record<number, Mark['moves'][]>) {
  const storage = openMemory();
  for (const [id, list] of Object.entries(kept))
    for (const moves of list) {
      storage.marks.add({ market: Number(id), ts: 500, price: 1000, direction: 1 });
      storage.marks.keep(storage.marks.list(Number(id))[0]!.id, moves);
    }
  return marksView(storage, 0);
}

const near = (value: number) => expect.closeTo(value, 9) as number;
const NOTHING = { mean: null, correct: null, count: 0 };

const MOVES = [
  [30, null, 10],
  [10, null, 20],
  [-5, null, 11],
];
/** By hand, after 10 bps: 20, 0 and −15 after 5 min; 0, 10 and 1 after 60 min. Zero is not correct. */
const STATS = [
  { mean: near(5 / 3), correct: near(1 / 3), count: 3 },
  NOTHING,
  { mean: near(11 / 3), correct: near(2 / 3), count: 3 },
];

it('gives the mean after fees and the share of correct marks for each horizon', () => {
  const { marks, own, all } = viewOf({ 0: MOVES });
  expect(marks.map(({ moves }) => moves)).toEqual(MOVES.toReversed()); // the newest comes first
  expect(own).toEqual(STATS);
  expect(all).toEqual(STATS);
});

it('counts the marks of a ticker that is not recorded under all tickers only', () => {
  const { marks, own, all } = viewOf({ 0: MOVES, 7: [[50, 40, null]] });
  expect(marks).toHaveLength(3);
  expect(own).toEqual(STATS);
  expect(all).toEqual([
    { mean: near(45 / 4), correct: near(2 / 4), count: 4 }, // 20 + 0 − 15 + 40
    { mean: near(30), correct: 1, count: 1 },
    STATS[2],
  ]);
});

it('gives unknown statistics for a ticker without marks, and those of the others', () => {
  const { marks, own, all } = viewOf({ 7: MOVES });
  expect(marks).toEqual([]);
  expect(own).toEqual([NOTHING, NOTHING, NOTHING]);
  expect(all).toEqual(STATS);
});

it('does not take a move of exactly the fees for a correct one because of rounding', () => {
  const move = toBps(1000, 999, -1);
  expect(move).toBeGreaterThan(10); // 10.000000000000009
  const { own } = viewOf({ 0: [[move, 10.001, null]] });
  expect(own.map(({ correct }) => correct)).toEqual([0, 1, null]);
});
