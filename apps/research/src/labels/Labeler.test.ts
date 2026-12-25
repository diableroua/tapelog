import { DEFAULTS, random, type Side, type Trade } from '@tapelog/core';
import { describe, expect, it } from 'vitest';
import { Labeler, type LabelEvent } from './Labeler.ts';

let id = 0;
const trade = (ts: number, price: number, qty: number, side: Side): Trade => ({
  id: id++,
  ts,
  price,
  qty,
  side,
});

describe('Labeler', () => {
  const params = { ...DEFAULTS, windowMs: 100_000 };
  /** 990 small series, then 10 large ones with effects from 0 to 0.9, to fill the window. */
  const history = () => {
    const trades: Trade[] = [];
    for (let i = 0; i < 990; i++)
      trades.push(trade(i * 100, 1000, 0.001 + (i % 10) / 10_000, i % 2 ? 1 : -1));
    for (let i = 0; i < 10; i++) {
      trades.push(
        trade(99_000 + i * 100, 1000 + i / 10, 10 + i, 1),
        trade(99_060 + i * 100, 1000, 0.001, -1),
      );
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
    const events = run([
      ...history(),
      trade(101_000, 1000, 50, 1),
      trade(101_200, 1000, 0.001, -1),
    ]);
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
