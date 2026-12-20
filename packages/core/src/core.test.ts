import { describe, expect, it } from 'vitest';
import {
  DEFAULTS,
  Labeler,
  OutcomeTracker,
  RollingRank,
  SeriesBuilder,
  blockBootstrap,
  dropOverlaps,
  median,
  random,
  type LabelEvent,
  type Side,
  type Trade,
} from './index.ts';

let id = 0;
const trade = (ts: number, price: number, qty: number, side: Side): Trade => ({ id: id++, ts, price, qty, side });

describe('SeriesBuilder', () => {
  it('matches a hand-calculated example', () => {
    const builder = new SeriesBuilder(50);
    const closed = [
      trade(0, 1000, 1, -1),
      trade(100, 1001, 2, 1),
      trade(120, 1000, 1, -1), // an opposite trade does not break the buy series
      trade(150, 1002, 3, 1), // pause of exactly 50 ms
      trade(201, 1002, 1, 1), // pause of 51 ms: new series
    ].flatMap((t) => builder.push(t));

    expect(closed).toHaveLength(2);
    expect(closed[0]).toMatchObject({ side: -1, knownTs: 170, priceBefore: 1001, lastPrice: 1000, usd: 1000 });
    expect(closed[0]!.effectBps).toBeCloseTo(9.99, 2); // 1001 → 1000 down
    expect(closed[1]).toMatchObject({ side: 1, startTs: 100, knownTs: 200, trades: 2, usd: 2002 + 3006 });
    expect(closed[1]!.effectBps).toBeCloseTo(20, 6); // 1000 → 1002 up
  });
});

describe('RollingRank', () => {
  it('matches a direct count', () => {
    const next = random(7);
    const ranks = new RollingRank(50, 1000);
    const all: { ts: number; bin: number }[] = [];
    for (let ts = 0; ts < 20_000; ts += 10) {
      const bin = Math.floor(next() * 50);
      const window = all.filter((x) => x.ts > ts - 1000);
      const below = window.filter((x) => x.bin < bin).length;
      const equal = window.filter((x) => x.bin === bin).length;
      const expected = window.length ? (100 * (below + equal / 2)) / window.length : undefined;
      expect(ranks.rank(ts, bin)).toBe(expected);
      ranks.add(ts, bin);
      all.push({ ts, bin });
    }
  });
});

describe('Labeler', () => {
  const params = { ...DEFAULTS, windowMs: 100_000 };
  /** 990 small series, then 10 large ones with effects from 0 to 0.9, to fill the window. */
  const history = () => {
    const trades: Trade[] = [];
    for (let i = 0; i < 990; i++) trades.push(trade(i * 100, 1000, 0.001 + (i % 10) / 10_000, i % 2 ? 1 : -1));
    for (let i = 0; i < 10; i++) {
      trades.push(trade(99_000 + i * 100, 1000 + i / 10, 10 + i, 1), trade(99_060 + i * 100, 1000, 0.001, -1));
    }
    return trades;
  };
  const run = (trades: Trade[]) => {
    const labeler = new Labeler(params);
    return trades.flatMap((t) => labeler.push(t));
  };

  it('labels pushed, then reverted once half of the move is lost', () => {
    const events = run([
      ...history(),
      trade(101_000, 1002, 50, 1),
      trade(101_200, 1001.1, 0.001, -1),
      trade(101_500, 1001, 0.001, -1),
    ]);
    expect(events.map((e) => [e.label, e.knownTs])).toEqual([
      ['pushed', 101_050],
      ['reverted', 101_500],
    ]);
  });

  it('labels a large series without a move as absorbed', () => {
    const events = run([...history(), trade(101_000, 1000, 50, 1), trade(101_200, 1000, 0.001, -1)]);
    expect(events.map((e) => e.label)).toEqual(['absorbed']);
  });

  it('does not change past labels when new data is appended', () => {
    const next = random(3);
    let ts = 0;
    let price = 1000;
    const trades = Array.from({ length: 30_000 }, () => {
      ts += Math.floor(next() * 60);
      price += Math.round((next() - 0.5) * 4) / 10;
      return trade(ts, price, next() ** 8 * 10, next() > 0.5 ? 1 : -1);
    });
    const half = trades.slice(0, 20_000);
    const before: LabelEvent[] = run(half);
    expect(before.length).toBeGreaterThan(10);
    expect(run(trades).slice(0, before.length)).toEqual(before);
  });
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
    expect(done[0]).toMatchObject({ entryTs: 1200, entryPrice: 1000, exitTs: 6300, exitPrice: 990 });
    expect(done[0]!.retBps).toBeCloseTo(100, 6);
  });

  it('skips a case with a hole in the data', () => {
    const tracker = new OutcomeTracker<{ knownTs: number; side: Side }>(1000, [5000]);
    tracker.add({ knownTs: 0, side: 1 });
    expect([trade(1000, 1, 1, 1), trade(60_000, 2, 1, 1)].flatMap((t) => tracker.push(t))).toEqual([]);
  });
});

it('dropOverlaps keeps the first of overlapping cases', () => {
  const items = [[0, 10], [5, 15], [10, 20], [19, 30], [20, 30]].map(([entryTs, exitTs]) => ({ entryTs: entryTs!, exitTs: exitTs! }));
  expect(dropOverlaps(items).map((i) => i.entryTs)).toEqual([0, 10, 20]);
});

it('statistics', () => {
  expect(median([3, 1, 2])).toBe(2);
  expect(median([4, 1, 2, 3])).toBe(2.5);
  expect(blockBootstrap([[1, 1], [1]])).toEqual([1, 1]);
  const [low, high] = blockBootstrap(Array.from({ length: 100 }, (_, i) => [i % 2]));
  expect(low).toBeGreaterThan(0.35);
  expect(low).toBeLessThan(0.45);
  expect(high).toBeGreaterThan(0.55);
  expect(high).toBeLessThan(0.65);
});
