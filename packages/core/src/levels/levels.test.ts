import { describe, expect, it } from 'vitest';
import { random } from '../random.ts';
import { toBps, type Side, type Trade } from '../series/index.ts';
import { ReactionTracker, VisitDetector, levelOf, type Visit } from './index.ts';

const trade = (ts: number, price: number): Trade => ({ id: ts, ts, price, qty: 1, side: 1 });
const visit = (ts: number, approach: Side): Visit => ({ level: 0, ts, price: 1000, approach });

describe('VisitDetector', () => {
  const visits = (prices: number[]) => {
    const detector = new VisitDetector(10);
    return prices.flatMap((price, ts) => detector.push(trade(ts, price)) ?? []);
  };

  it('counts a new visit only after price moved a step away', () => {
    const found = visits([105, 112, 109, 111, 119, 120, 119, 130, 119]);
    expect(found.map((v) => [v.ts, v.level, v.approach])).toEqual([
      [1, 11, 1],
      // 109 and 111 stay near levels 10 and 11
      [5, 12, 1],
      [7, 13, 1], // two buckets above level 11
      [8, 11, -1],
    ]);
  });

  it('puts an edge price into the upper bucket', () => {
    expect(levelOf(0.3, 0.1)).toBe(3);
  });
});

describe('ReactionTracker', () => {
  const react = (approach: Side, trades: [number, number][], delayMs = 0) => {
    const tracker = new ReactionTracker(1, 100, 60_000, delayMs);
    tracker.add(visit(0, approach));
    return trades.flatMap(([ts, price]) => tracker.push(trade(ts, price)));
  };

  it('finds which bound is reached first', () => {
    const down: [number, number][] = [
      [0, 1000],
      [5000, 991],
      [6000, 990],
      [7000, 1010],
    ];
    expect(react(1, down)).toMatchObject([{ result: 'held', exitTs: 6000, exitPrice: 990 }]);
    expect(react(-1, down)).toMatchObject([{ result: 'broken', exitTs: 6000 }]);
    expect(react(1, down)[0]!.fadeBps).toBeCloseTo(100, 6);
  });

  it('ends without a reaction at the horizon, even at an unchanged price', () => {
    expect(
      react(1, [
        [0, 1000],
        [59_999, 1001],
        [60_000, 1001],
      ]),
    ).toMatchObject([{ result: 'none', exitTs: 60_000 }]);
  });

  it('enters after the delay', () => {
    const done = react(
      1,
      [
        [0, 1000],
        [999, 900],
        [1000, 1100],
        [2000, 1080],
      ],
      1000,
    );
    expect(done).toMatchObject([{ entryTs: 1000, entryPrice: 1100, result: 'held' }]);
  });

  it('ends each of many overlapping reactions at the first price past X or at the horizon', () => {
    const next = random(7);
    const ticks: [number, number][] = [];
    for (let price = 1000, ts = 0; ts < 200_000; ts += 100) {
      price = Math.round((price + (next() < 0.5 ? -0.1 : 0.1)) * 10) / 10; // every tick moves the price
      ticks.push([ts, price]);
    }
    const tracker = new ReactionTracker(0.1, 10, 30_000);
    const found = ticks.flatMap(([ts, price], i) => {
      if (i % 7 === 0) tracker.add({ level: 0, ts, price, approach: i % 2 ? 1 : -1 });
      return tracker.push(trade(ts, price));
    });
    // Checking every reaction at every tick, as the definition says
    const expected = ticks.flatMap(([entryTs, entryPrice], i) => {
      if (i % 7) return [];
      const side = i % 2 ? -1 : 1;
      const end = ticks.slice(i + 1).find(([ts, price]) => {
        const fade = toBps(entryPrice, price, side);
        return ts - entryTs >= 30_000 || Math.abs(fade) >= 10;
      });
      if (!end) return [];
      const fade = toBps(entryPrice, end[1], side);
      let result = fade >= 10 ? 'held' : 'broken';
      if (end[0] - entryTs >= 30_000) result = 'none';
      return [{ entryTs, exitTs: end[0], result }];
    });
    const byEntry = <T extends { entryTs: number }>(items: T[]) =>
      [...items].sort((a, b) => a.entryTs - b.entryTs);
    expect(found.length).toBeGreaterThan(100);
    expect(
      byEntry(found).map(({ entryTs, exitTs, result }) => ({ entryTs, exitTs, result })),
    ).toEqual(byEntry(expected));
  });

  // docs/spec.md, Levels: X against the approach is held, X along it is broken. Prices exact in binary make the
  // move exact: 1024 → 1022 is −2/1024 = −19.53125 bps and 1024 → 1026 is +19.53125 bps.
  it('ends a reaction at a move of exactly X, not at a move just under it', () => {
    const exact = (approach: Side, prices: number[]) => {
      const tracker = new ReactionTracker(1, 19.53125, 60_000);
      tracker.add(visit(0, approach));
      return [1024, ...prices].flatMap((price, i) => tracker.push(trade(i * 1000, price)));
    };
    // Approached from below: a fall is against the approach.
    expect(exact(1, [1022.01])).toEqual([]);
    expect(exact(1, [1022.01, 1022])).toMatchObject([
      { result: 'held', exitPrice: 1022, fadeBps: 19.53125 },
    ]);
    expect(exact(1, [1025.99])).toEqual([]);
    expect(exact(1, [1025.99, 1026])).toMatchObject([
      { result: 'broken', exitPrice: 1026, fadeBps: -19.53125 },
    ]);
    // Approached from above: the same moves swap meaning.
    expect(exact(-1, [1026])).toMatchObject([{ result: 'held', exitPrice: 1026 }]);
    expect(exact(-1, [1022])).toMatchObject([{ result: 'broken', exitPrice: 1022 }]);
  });

  // docs/spec.md, Levels: X is never less than one step at the entry price. From 1000 with a step of 10, one step
  // is 100 bps: the bounds are 990 and 1010 for X of 0 and 50 bps, and 980 and 1020 for X of 200 bps.
  it.each([
    { xBps: 0, below: 990, above: 1010 },
    { xBps: 50, below: 990, above: 1010 },
    { xBps: 100, below: 990, above: 1010 },
    { xBps: 200, below: 980, above: 1020 },
  ])(
    'never reacts to less than one step at the entry price (X = $xBps bps)',
    ({ xBps, below, above }) => {
      const results = (approach: Side, price: number) => {
        const tracker = new ReactionTracker(10, xBps, 60_000);
        tracker.add(visit(0, approach));
        return [1000, price]
          .flatMap((p, i) => tracker.push(trade(i * 1000, p)))
          .map(({ result }) => result);
      };
      for (const approach of [1, -1] as const) {
        expect(results(approach, below + 0.01)).toEqual([]);
        expect(results(approach, above - 0.01)).toEqual([]);
        expect(results(approach, below)).toEqual([approach === 1 ? 'held' : 'broken']);
        expect(results(approach, above)).toEqual([approach === 1 ? 'broken' : 'held']);
      }
    },
  );

  it('takes the step at the price of the entry, not of the visit, and for each reaction on its own', () => {
    // One step of 10 is 100 bps at 1000, but 50 bps at 2000, where X of 60 bps (12) is the larger one.
    const tracker = new ReactionTracker(10, 60, 60_000, 1000);
    tracker.add(visit(0, 1));
    tracker.add(visit(2000, 1));
    const prices: [number, number][] = [
      [1000, 2000], // the first entry: 1988 and 2012
      [2000, 2011.9],
      [3000, 2012], // broken; the second entry: 60 bps of 2012 is 12.072
      [4000, 2024.07],
      [5000, 2024.08],
    ];
    const done = prices.flatMap(([ts, price]) => tracker.push(trade(ts, price)));
    expect(done.map(({ entryPrice, exitPrice }) => [entryPrice, exitPrice])).toEqual([
      [2000, 2012],
      [2012, 2024.08],
    ]);
  });

  // Steps and prices that are not exact in binary: a move of one step must count at every price.
  it('counts a move of exactly one step whatever the rounding', () => {
    for (let i = 1000; i < 3000; i++) {
      const tracker = new ReactionTracker(0.1, 10, 60_000);
      tracker.add(visit(0, 1));
      tracker.add(visit(0, -1));
      tracker.push(trade(0, i / 100));
      expect(tracker.push(trade(1000, (i + 10) / 100)).map(({ result }) => result)).toEqual([
        'broken',
        'held',
      ]);
    }
  });

  // 10 bps of 100 000 is a step of 100, and of 100 a step of 0.1. In floating point 100 100 / 100 000 − 1 and its
  // likes come out just under 0.001, so X must allow for rounding also when it is the chosen size.
  it.each([
    { step: 100, entry: 100_000, below: 99_900, above: 100_100 },
    { step: 0.1, entry: 100, below: 99.9, above: 100.1 },
  ])(
    'counts a move of exactly X when X equals the step ($step at $entry)',
    ({ step, entry, below, above }) => {
      const result = (approach: Side, price: number) => {
        const tracker = new ReactionTracker(step, 10, 60_000);
        tracker.add(visit(0, approach));
        return [entry, price].flatMap((p, i) => tracker.push(trade(i * 1000, p)))[0]?.result;
      };
      expect([result(1, above), result(-1, above)]).toEqual(['broken', 'held']);
      expect([result(1, below), result(-1, below)]).toEqual(['held', 'broken']);
    },
  );

  it('drops a case with a hole in the data', () => {
    expect(
      react(1, [
        [0, 1000],
        [80_000, 900],
      ]),
    ).toEqual([]);
  });
});
