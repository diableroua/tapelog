import { describe, expect, it } from 'vitest';
import type { Side, Trade } from '../series/index.ts';
import { Aggregator, aftermath, type Bar } from './index.ts';

const trade = (ts: number, price: number, qty = 1, side: Side = 1): Trade => ({
  id: ts,
  ts,
  price,
  qty,
  side,
});
const flat = (ts: number, price: number): Bar => ({
  ts,
  open: price,
  high: price,
  low: price,
  close: price,
});

it('Aggregator builds bars and cells', () => {
  const aggregator = new Aggregator(10);
  for (const t of [
    trade(1000, 105),
    trade(1500, 99, 2, -1),
    trade(1999, 101),
    trade(2000, 102),
    trade(60_000, 103),
  ]) {
    aggregator.push(t);
  }
  const { bars, cells } = aggregator.drain();
  expect(bars).toEqual([
    { ts: 1000, open: 105, high: 105, low: 99, close: 101 },
    flat(2000, 102),
    flat(60_000, 103),
  ]);
  expect(cells).toEqual([
    { minute: 0, level: 10, buyUsd: 105 + 101 + 102, sellUsd: 0, trades: 3 },
    { minute: 0, level: 9, buyUsd: 0, sellUsd: 198, trades: 1 },
    { minute: 60_000, level: 10, buyUsd: 103, sellUsd: 0, trades: 1 },
  ]);
  expect(aggregator.drain()).toEqual({ bars: [], cells: [] });
});

describe('aftermath', () => {
  const series = { side: 1 as Side, knownTs: 10_500, priceBefore: 1000, lastPrice: 1010 };
  const bars = [
    flat(10_000, 1001),
    flat(11_000, 1008),
    flat(19_000, 1006),
    flat(20_000, 1),
    flat(30_000, 1005),
    flat(70_000, 1003),
  ];

  it('uses only complete bars and stays unknown until the time comes', () => {
    // At 20.5 s the last complete bar is 19–20 s.
    expect(aftermath(series, bars, 20_499).retention).toEqual([null, null, null]);
    expect(aftermath(series, bars, 20_500).retention[0]).toBeCloseTo(60, 6);
    // No bar within 10 s before 70.5 s.
    expect(aftermath(series, bars, 400_000).retention.slice(1)).toEqual([null, null]);
  });

  it('finds the first second when half of the effect was lost', () => {
    const calm = bars.filter((b) => b.ts !== 20_000);
    expect(aftermath(series, calm, 30_999).revertedTs).toBe(null);
    expect(aftermath(series, calm, 31_000).revertedTs).toBe(31_000);
    expect(aftermath({ ...series, lastPrice: 1000 }, calm, 40_000).revertedTs).toBe(null);
  });

  // docs/spec.md, Retention: the move from the price before the series 10 s, 1 min and 5 min after it became known.
  it('measures retention at 10 s, 1 min and 5 min from the close of the last complete bar', () => {
    const known = { ...series, knownTs: 0 };
    const first = { ts: 9_000, open: 1001, high: 1003, low: 999, close: 1002 };
    const { retention } = aftermath(
      known,
      [first, flat(59_000, 1005), flat(299_000, 990)],
      300_000,
    );
    expect(retention[0]).toBeCloseTo(20, 9); // 1000 → 1002, the close
    expect(retention[1]).toBeCloseTo(50, 9); // 1000 → 1005
    expect(retention[2]).toBeCloseTo(-100, 9); // 1000 → 990
  });

  // docs/spec.md: retention stays unknown when there was no trade in the 10 s before the needed moment.
  it('knows retention from a bar that started exactly 10 s before the moment, not 1 ms earlier', () => {
    const bar = [flat(1_000, 1003)];
    expect(aftermath({ ...series, knownTs: 1_000 }, bar, 11_000).retention[0]).toBeCloseTo(30, 9);
    expect(aftermath({ ...series, knownTs: 1_001 }, bar, 11_001).retention[0]).toBe(null);
  });

  // docs/spec.md, Labels: reverted when a pushed series lost half of its effect within 1 min.
  it('finds a reversal in the bar that ends at 1 min, not in the one after it', () => {
    const known = { ...series, knownTs: 0 }; // 1000 → 1010: half lost at 1005
    expect(aftermath(known, [flat(59_000, 1005)], 400_000).revertedTs).toBe(60_000);
    expect(aftermath(known, [flat(60_000, 1005)], 400_000).revertedTs).toBe(null);
  });

  it('finds the reversal of a sell series when the high comes back half way', () => {
    const sell = { side: -1 as Side, knownTs: 0, priceBefore: 1000, lastPrice: 990 }; // half lost at 995
    const bounce = { ts: 5_000, open: 990, high: 995, low: 989, close: 990 };
    expect(aftermath(sell, [{ ...bounce, high: 994.9 }], 60_000).revertedTs).toBe(null);
    expect(aftermath(sell, [bounce], 60_000).revertedTs).toBe(6_000);
  });
});
