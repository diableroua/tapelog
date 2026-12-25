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
