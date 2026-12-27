import { HOUR } from '@tapelog/core';
import { expect, it } from 'vitest';
import { cleanBefore } from '../storage/index.ts';
import { storeAll } from '../testing/storeAll.ts';
import { keepResults } from './keepResults.ts';
import { listMarks } from './listMarks.ts';

const MARK_TS = 500;
/** By hand: 27 h after the mark. */
const KEPT_FROM = 97_200_500;
/** Cleanings that delete no price of the mark, and one that may. */
const EARLIER = MARK_TS - 1;
const LIMIT = MARK_TS;

/** A mark down that enters at 1000 in second 2, and a price after 5 min, 15 min and 60 min as far as given. */
function setup(exits: number[]) {
  const prices = [
    [2000, 1000],
    ...exits.map((price, i) => [[302_000, 902_000, 3_602_000][i], price]),
  ];
  const storage = storeAll(
    prices.map(([ts, price], id) => ({ id, ts: ts!, price: price!, qty: 1, side: 1 })),
  );
  storage.marks.add({ market: 0, ts: MARK_TS, price: 1000, direction: -1 });
  const movesOf = (market = 0) => listMarks(storage, market)[0]!.moves;
  const keptOf = (market = 0) => storage.marks.list(market).map(({ moves }) => moves);
  return { storage, movesOf, keptOf };
}

it('keeps a result 27 h after its mark, not a ms earlier', () => {
  const { storage, keptOf } = setup([990, 1010, 980]);
  keepResults(storage, 0, { nowTs: KEPT_FROM - 1, deleteBefore: EARLIER });
  expect(keptOf()).toEqual([null]);
  keepResults(storage, 0, { nowTs: KEPT_FROM, deleteBefore: EARLIER });
  const [moves] = keptOf();
  // Down from 1000: to 990 is 1% for the mark, to 1010 is 1% against it, to 980 is 2% for it.
  [100, -100, 200].forEach((move, i) => expect(moves![i]).toBeCloseTo(move, 6));
});

it('a kept result stays when its prices are deleted', () => {
  const { storage, movesOf } = setup([990, 1010, 980]);
  const before = movesOf();
  keepResults(storage, 0, { nowTs: KEPT_FROM, deleteBefore: EARLIER });
  expect([...cleanBefore(storage, 0, 2 * HOUR, () => {})]).not.toEqual([]);
  expect(storage.bars.firstTs(0)).toBeUndefined();
  expect(before).not.toContain(null);
  expect(movesOf()).toEqual(before);
});

it('keeps an unknown move only when its prices may be deleted, and does not calculate it again when a price comes later', () => {
  const { storage, keptOf } = setup([990]);
  storage.marks.add({ market: 0, ts: 100_000, price: 1000, direction: 1 }); // made in a gap
  const nowTs = KEPT_FROM + HOUR;
  const known = [expect.closeTo(100, 6), null, null];
  keepResults(storage, 0, { nowTs, deleteBefore: EARLIER });
  expect(keptOf()).toEqual([null, null]); // the newest mark comes first
  keepResults(storage, 0, { nowTs, deleteBefore: LIMIT });
  expect(keptOf()).toEqual([null, known]);
  keepResults(storage, 0, { nowTs, deleteBefore: 100_000 });
  expect(keptOf()).toEqual([[null, null, null], known]);
  const bar = { open: 1100, high: 1100, low: 1100, close: 1100 };
  const times = [101_000, 401_000, 902_000, 1_001_000, 3_602_000, 3_701_000];
  storage.bars.add(
    0,
    times.map((ts) => ({ ts, ...bar })),
    [],
  );
  keepResults(storage, 0, { nowTs: nowTs + HOUR, deleteBefore: 100_000 });
  expect(keptOf()).toEqual([[null, null, null], known]);
  expect(listMarks(storage, 0).map(({ moves }) => moves)).toEqual(keptOf());
});

it('leaves the marks of other markets alone', () => {
  const { storage, keptOf } = setup([990]);
  storage.marks.add({ market: 1, ts: MARK_TS, price: 1000, direction: -1 });
  keepResults(storage, 0, { nowTs: KEPT_FROM, deleteBefore: LIMIT });
  expect(keptOf(0)).toEqual([[expect.closeTo(100, 6), null, null]]);
  expect(keptOf(1)).toEqual([null]);
});

it('keeps all results that are due or none', () => {
  const { storage, keptOf } = setup([990]);
  storage.marks.add({ market: 0, ts: MARK_TS, price: 1000, direction: 1 });
  const keep = storage.marks.keep.bind(storage.marks);
  let calls = 0;
  storage.marks.keep = (id, moves) => {
    calls += 1;
    if (calls === 2) throw new Error('disk is full');
    keep(id, moves);
  };
  expect(() => keepResults(storage, 0, { nowTs: KEPT_FROM, deleteBefore: LIMIT })).toThrow(
    'disk is full',
  );
  expect(keptOf()).toEqual([null, null]);
});

// docs/designs/2026-12-27-mark-results.md: never fixed before a hole around it could still be filled.
it('calculates a result at every look until it is kept, so a hole filled after 27 h still counts', () => {
  const { storage, movesOf, keptOf } = setup([990]);
  keepResults(storage, 0, { nowTs: KEPT_FROM, deleteBefore: EARLIER });
  expect(movesOf()).toEqual([expect.closeTo(100, 6), null, null]);
  storage.bars.add(0, [{ ts: 902_000, open: 1010, high: 1010, low: 1010, close: 1010 }], []);
  const filled = [expect.closeTo(100, 6), expect.closeTo(-100, 6), null];
  expect(movesOf()).toEqual(filled);
  keepResults(storage, 0, { nowTs: KEPT_FROM, deleteBefore: LIMIT });
  expect(keptOf()).toEqual([filled]);
});
