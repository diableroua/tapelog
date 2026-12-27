import { expect, it } from 'vitest';
import { storeAll } from '../testing/storeAll.ts';
import { listMarks } from './listMarks.ts';

it('a mark enters one second later and exits after the horizon', () => {
  const prices = [
    [0, 100],
    [1500, 200],
    [2000, 1000],
    [301_000, 1],
    [302_000, 990],
  ] as const;
  const storage = storeAll(prices.map(([ts, price], id) => ({ id, ts, price, qty: 1, side: 1 })));
  storage.marks.add({ market: 0, ts: 500, price: 100, direction: -1 });
  const [mark] = listMarks(storage, 0);
  expect(mark!.moves[0]).toBeCloseTo(100, 6);
  expect(mark!.moves.slice(1)).toEqual([null, null]);
});

it('gives kept moves as they are', () => {
  const storage = storeAll(
    [2000, 302_000].map((ts, id) => ({ id, ts, price: 1000 + id, qty: 1, side: 1 })),
  );
  for (const ts of [500, 600]) storage.marks.add({ market: 0, ts, price: 1000, direction: 1 });
  storage.marks.keep(1, [12.345, null, -6]);
  // The other mark is still calculated: from 1000 to 1001 is 10 bps.
  expect(listMarks(storage, 0).map(({ id, moves }) => [id, moves])).toEqual([
    [2, [expect.closeTo(10, 6), null, null]],
    [1, [12.345, null, -6]],
  ]);
});

// docs/spec.md, Marks: a move without a price within 10 s of the needed time is unknown.
it.each([
  { name: 'an entry 10 s late counts', times: [12_000, 312_000], move: 100 },
  { name: 'an entry 11 s late does not', times: [13_000, 313_000], move: null },
  { name: 'an exit 10 s late counts', times: [2000, 312_000], move: 100 },
  { name: 'an exit 11 s late does not', times: [2000, 313_000], move: null },
])('takes a price up to 10 s after the needed time: $name', ({ times, move }) => {
  const storage = storeAll(
    times.map((ts, id) => ({ id, ts, price: [1000, 1010][id]!, qty: 1, side: 1 })),
  );
  // Needed at second 2, and 5 min after the entry. From 1000 to 1010 is 1% up.
  storage.marks.add({ market: 0, ts: 1000, price: 1000, direction: 1 });
  const expected = move === null ? null : (expect.closeTo(move, 6) as number);
  expect(listMarks(storage, 0)[0]!.moves).toEqual([expected, null, null]);
});

// A mark is hardly ever made at a whole second, and the needed time is not rounded up to one.
it.each([
  { name: '9.5 s counts', second: 12_000, move: 100 },
  { name: '10.5 s does not', second: 13_000, move: null },
])('counts the 10 s from the needed time within a second: $name', ({ second, move }) => {
  const storage = storeAll(
    [second, second + 5 * 60_000].map((ts, id) => ({
      id,
      ts,
      price: [1000, 1010][id]!,
      qty: 1,
      side: 1,
    })),
  );
  storage.marks.add({ market: 0, ts: 1500, price: 1000, direction: 1 }); // needs a price at 2500
  const expected = move === null ? null : (expect.closeTo(move, 6) as number);
  expect(listMarks(storage, 0)[0]!.moves).toEqual([expected, null, null]);
});

it('enters and exits at the first price of a second, not at its last, highest or lowest', () => {
  const prices = [
    ...[1000, 900, 1250, 1200].map((price, i) => [2000 + i * 100, price]),
    ...[1100, 1300, 1050, 1210].map((price, i) => [302_000 + i * 100, price]),
  ];
  const storage = storeAll(
    prices.map(([ts, price], id) => ({ id, ts: ts!, price: price!, qty: 1, side: 1 })),
  );
  storage.marks.add({ market: 0, ts: 500, price: 1000, direction: 1 });
  // By hand: from 1000 to 1100 is 10%.
  expect(listMarks(storage, 0)[0]!.moves).toEqual([expect.closeTo(1000, 6), null, null]);
});
