import { DAY, HOUR, dayStart, type Trade } from '@tapelog/core';
import { describe, expect, it } from 'vitest';
import { HoleCursor, recentTrades, type HolePosition, type TradeSource } from './HoleCursor.ts';
import type { Hole } from './types.ts';

/** Two trades an hour from day 0 to 12:00 of day 2, the pair in one millisecond, with ids that are not ordered. */
const all: Trade[] = Array.from({ length: 120 }, (_, i) => ({
  id: `t${(i * 37) % 120}`,
  ts: Math.floor(i / 2) * HOUR,
  price: 1,
  qty: 1,
  side: 1,
}));
const point = (i: number) => ({ id: all[i]!.id, ts: all[i]!.ts });
const ids = (from: number, to: number) => all.slice(from, to).map((t) => t.id);

const archive = (day: number): TradeSource => ({
  trades: all.filter((t) => dayStart(t.ts) === day * DAY),
  fromTs: day * DAY,
  toTs: (day + 1) * DAY,
});
/** The last trades from index i. */
const rest = (i: number) => recentTrades(all.slice(i));

/** No hole here needs more sources than the 3 days of `all`: a cursor that asks for more never ends. */
const MAX_SOURCES = 5;

/** Fills the hole with the sources the connector would choose, and lists both. */
function fill(hole: Hole, sourceAt: (position: HolePosition) => TradeSource) {
  const cursor = new HoleCursor(hole, 'Test');
  const taken: Trade['id'][] = [];
  const positions: HolePosition[] = [];
  while (!cursor.isDone) {
    if (positions.length === MAX_SOURCES)
      throw new Error('The cursor never reaches the trade after the hole');
    positions.push(cursor.position);
    for (const batch of cursor.take(sourceAt(cursor.position)))
      taken.push(...batch.map((t) => t.id));
  }
  return { taken, positions };
}

describe('HoleCursor', () => {
  it('takes the trades between both ends from one list of the latest trades', () => {
    const { taken } = fill({ after: point(100), fromTs: 0, before: point(110) }, () => rest(90));
    expect(taken).toEqual(ids(101, 110));
  });

  it('takes nothing when the ends follow one another', () => {
    expect(
      fill({ after: point(100), fromTs: 0, before: point(101) }, () => rest(90)).taken,
    ).toEqual([]);
  });

  it('takes the rest of the millisecond at both ends by id', () => {
    // Trades 100 and 101 share a millisecond, and so do 108 and 109.
    expect(all[100]!.ts).toBe(all[101]!.ts);
    expect(
      fill({ after: point(100), fromTs: 0, before: point(109) }, () => rest(90)).taken,
    ).toEqual(ids(101, 109));
    expect(fill({ after: point(99), fromTs: 0, before: point(108) }, () => rest(90)).taken).toEqual(
      ids(100, 108),
    );
  });

  it('refuses a source without the trade before the hole', () => {
    expect(() => fill({ after: point(80), fromTs: 0, before: point(110) }, () => rest(90))).toThrow(
      `Test no longer has trade ${all[80]!.id}`,
    );
  });

  it('refuses a list of the latest trades without the trade after the hole', () => {
    const missing = recentTrades(all.slice(90).filter((_, i) => i !== 20));
    expect(() => fill({ after: point(100), fromTs: 0, before: point(110) }, () => missing)).toThrow(
      `Test has no trade ${all[110]!.id} after the hole`,
    );
  });

  it('continues a day archive with the latest trades from midnight', () => {
    const sourceAt = ({ ts }: HolePosition) =>
      ts < 2 * DAY ? archive(Math.floor(ts / DAY)) : rest(95);
    const { taken, positions } = fill(
      { after: point(60), fromTs: 0, before: point(110) },
      sourceAt,
    );
    expect(taken).toEqual(ids(61, 110));
    expect(positions).toEqual([point(60), { ts: 2 * DAY }]);
  });

  it('starts the history at a time from a day archive', () => {
    const sourceAt = ({ ts }: HolePosition) => archive(Math.floor(ts / DAY));
    const { taken, positions } = fill(
      { after: undefined, fromTs: DAY, before: point(70) },
      sourceAt,
    );
    expect(taken).toEqual(ids(48, 70));
    expect(positions).toEqual([{ ts: DAY }]);
  });

  it('starts the history at a time from the latest trades only when they start earlier', () => {
    const hole = { after: undefined, fromTs: all[100]!.ts, before: point(110) };
    expect(fill(hole, () => rest(99)).taken).toEqual(ids(100, 110));
    expect(() => fill(hole, () => rest(100))).toThrow(
      'Test has no complete data since 1970-01-03T02:00',
    );
  });

  it('refuses a day archive that starts after the position', () => {
    expect(() =>
      fill({ after: undefined, fromTs: 12 * HOUR, before: point(70) }, () => archive(1)),
    ).toThrow('no complete data');
  });

  it('refuses a day archive that ends the hole without the trade after it', () => {
    const day = archive(1);
    const broken = { ...day, trades: [...day.trades].filter((t) => t.id !== all[70]!.id) };
    expect(() => fill({ after: point(50), fromTs: 0, before: point(70) }, () => broken)).toThrow(
      `no trade ${all[70]!.id}`,
    );
  });

  it('refuses a day archive with a trade stamped at the next midnight instead of taking it twice', () => {
    const t = (id: string, ts: number): Trade => ({ id, ts, price: 1, qty: 1, side: 1 });
    const cursor = new HoleCursor(
      { after: { id: 'a', ts: DAY - 5 }, fromTs: 0, before: { id: 'd', ts: DAY + 9 } },
      'Test',
    );
    const rounded = { trades: [t('a', DAY - 5), t('b', DAY)], fromTs: 0, toTs: DAY };
    expect(() => [...cursor.take(rounded)]).toThrow(
      `Test gave trade b of 1970-01-02T00:00:00.000Z outside`,
    );
  });

  it('refuses a source with a trade before its start', () => {
    const day = archive(1);
    const early = { ...day, trades: [all[47]!, ...day.trades] };
    expect(() => fill({ after: point(50), fromTs: 0, before: point(70) }, () => early)).toThrow(
      'outside',
    );
  });

  it('finds the trade before the hole in the cut oldest millisecond of the latest trades', () => {
    // Trades 100 and 101 share the oldest millisecond of the list.
    expect(
      fill({ after: point(101), fromTs: 0, before: point(105) }, () => rest(100)).taken,
    ).toEqual(ids(102, 105));
  });

  it('gives a large hole in batches', () => {
    const many: Trade[] = Array.from({ length: 45_000 }, (_, i) => ({
      id: i,
      ts: i,
      price: 1,
      qty: 1,
      side: 1,
    }));
    const cursor = new HoleCursor(
      { after: { id: 0, ts: 0 }, fromTs: 0, before: { id: 44_999, ts: 44_999 } },
      'Test',
    );
    const sizes = [...cursor.take(recentTrades(many))].map((batch) => batch.length);
    expect(sizes).toEqual([20_000, 20_000, 4998]);
    expect(cursor.isDone).toBe(true);
  });
});
