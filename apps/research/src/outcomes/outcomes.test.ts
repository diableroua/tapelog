import type { Side, Trade } from '@tapelog/core';
import { describe, expect, it } from 'vitest';
import { dropOverlaps } from './dropOverlaps.ts';
import { OutcomeTracker } from './OutcomeTracker.ts';

let id = 0;
const trade = (ts: number, price: number, qty: number, side: Side): Trade => ({
  id: id++,
  ts,
  price,
  qty,
  side,
});

describe('OutcomeTracker', () => {
  it('enters after the delay and exits after the horizon', () => {
    const tracker = new OutcomeTracker<{ knownTs: number; side: Side }>(1000, [5000]);
    tracker.add({ knownTs: 0, side: -1 });
    const done = [
      trade(999, 1, 1, 1),
      trade(1200, 1000, 1, 1),
      trade(6199, 1, 1, 1),
      trade(6300, 990, 1, 1),
    ].flatMap((t) => tracker.push(t));
    expect(done).toHaveLength(1);
    expect(done[0]).toMatchObject({
      entryTs: 1200,
      entryPrice: 1000,
      exitTs: 6300,
      exitPrice: 990,
    });
    expect(done[0]!.retBps).toBeCloseTo(100, 6);
  });

  it('skips a case with a hole in the data', () => {
    const tracker = new OutcomeTracker<{ knownTs: number; side: Side }>(1000, [5000]);
    tracker.add({ knownTs: 0, side: 1 });
    expect([trade(1000, 1, 1, 1), trade(60_000, 2, 1, 1)].flatMap((t) => tracker.push(t))).toEqual(
      [],
    );
  });
});

it('dropOverlaps keeps the first of overlapping cases', () => {
  const items = [
    [0, 10],
    [5, 15],
    [10, 20],
    [19, 30],
    [20, 30],
  ].map(([entryTs, exitTs]) => ({ entryTs: entryTs!, exitTs: exitTs! }));
  expect(dropOverlaps(items).map((i) => i.entryTs)).toEqual([0, 10, 20]);
});
