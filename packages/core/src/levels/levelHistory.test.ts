import { expect, it } from 'vitest';
import type { Bar } from '../bars/types.ts';
import { levelHistory } from './levelHistory.ts';

const flat = (ts: number, price: number): Bar => ({
  ts,
  open: price,
  high: price,
  low: price,
  close: price,
});

it('levelHistory finds visits and reactions', () => {
  const bars = [flat(0, 1005), flat(1000, 1011), flat(2000, 1025), flat(3000, 1014)];
  const { visits, reactions } = levelHistory([bars], 10, 100, 60_000);
  expect(visits.map((v) => [v.ts, v.level, v.approach])).toEqual([
    [1000, 101, 1],
    [2000, 102, 1],
  ]);
  expect([...reactions.values()].map((r) => [r.visit.level, r.result])).toEqual([
    [101, 'broken'],
    [102, 'held'],
  ]);
});

// The order of high and low inside a second is unknown; levelHistory reads a rising bar (close ≥ open) as open,
// low, high, close and a falling one as open, high, low, close. One bar reaches both bounds of the visit made at
// its open (1011, level 101, from below): X = 100 bps puts held at 1000.89 and broken at 1021.11.
it('levelHistory reads the low first in a rising bar and the high first in a falling one', () => {
  const resultAt101 = (close: number) => {
    const bar = { ts: 1000, open: 1011, high: 1022, low: 1000, close };
    const { visits, reactions } = levelHistory([[flat(0, 1005), bar]], 10, 100, 60_000);
    const visit = visits.find((v) => v.level === 101)!;
    expect(visit).toMatchObject({ ts: 1000, price: 1011, approach: 1 });
    return reactions.get(visit)?.result;
  };
  expect(resultAt101(1015)).toBe('held'); // rising: 1011, 1000 (−108.8 bps), then 1022
  expect(resultAt101(1011)).toBe('held'); // close = open counts as rising
  expect(resultAt101(1005)).toBe('broken'); // falling: 1011, 1022 (+108.8 bps), then 1000
});

// docs/spec.md, Levels: X is never less than one step. X = 10 bps of 1011 is about 1, the step is 10: moving inside
// level 101 decides nothing, 1001 and 1021 do.
it('levelHistory does not count a move inside the level as a reaction', () => {
  const resultAfter = (...prices: number[]) => {
    const bars = [1005, 1011, ...prices].map((price, i) => flat(i * 1000, price));
    const { visits, reactions } = levelHistory([bars], 10, 10, 60_000);
    return reactions.get(visits.find((v) => v.level === 101)!)?.result;
  };
  expect(resultAfter(1019.9, 1010.1)).toBeUndefined();
  expect(resultAfter(1019.9, 1001)).toBe('held');
  expect(resultAfter(1010.1, 1021)).toBe('broken');
});

// X = 10 bps of 100 000 is exactly the step of 100: 100 100 is reached first, so what follows does not matter.
it('levelHistory ends a reaction at exactly one step when X equals the step', () => {
  const bars = [99_950, 100_000, 100_100, 99_890].map((price, i) => flat(i * 1000, price));
  const { visits, reactions } = levelHistory([bars], 100, 10, 60_000);
  expect(reactions.get(visits[0]!)).toMatchObject({
    result: 'broken',
    entryPrice: 100_000,
    exitPrice: 100_100,
  });
});

it('levelHistory carries nothing over a hole', () => {
  const before = [flat(0, 1005), flat(1000, 1011)];
  const after = [flat(1_800_000, 1000), flat(1_801_000, 1011)];
  const whole = levelHistory([[...before, ...after]], 10, 100, 3600_000);
  expect([...whole.reactions.values()].map((r) => r.result)).toEqual(['held']);
  const { visits, reactions } = levelHistory([before, after], 10, 100, 3600_000);
  // 1000 after the hole is not a visit: where price came from is unknown.
  expect(visits.map((v) => v.ts)).toEqual([1000, 1_801_000]);
  expect(reactions.size).toBe(0);
});
