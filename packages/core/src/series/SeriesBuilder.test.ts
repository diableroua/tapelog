import { describe, expect, it } from 'vitest';
import { SeriesBuilder, type Side, type Trade } from './index.ts';

let id = 0;
const trade = (ts: number, price: number, qty: number, side: Side): Trade => ({
  id: id++,
  ts,
  price,
  qty,
  side,
});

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
    expect(closed[0]).toMatchObject({
      side: -1,
      knownTs: 170,
      priceBefore: 1001,
      lastPrice: 1000,
      usd: 1000,
    });
    expect(closed[0]!.effectBps).toBeCloseTo(9.99, 2); // 1001 → 1000 down
    expect(closed[1]).toMatchObject({
      side: 1,
      startTs: 100,
      knownTs: 200,
      trades: 2,
      usd: 2002 + 3006,
    });
    expect(closed[1]!.effectBps).toBeCloseTo(20, 6); // 1000 → 1002 up
  });

  it('starts a series at the first trade when the price before it is given', () => {
    expect(new SeriesBuilder(50).push(trade(0, 1000, 1, 1))).toEqual([]);
    const builder = new SeriesBuilder(50, 999);
    builder.push(trade(0, 1000, 1, 1));
    expect(builder.advance(Infinity)).toMatchObject([
      { startTs: 0, priceBefore: 999, lastPrice: 1000, trades: 1 },
    ]);
  });
});
