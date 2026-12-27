import { DAY, HOUR, MINUTE, SECOND, type Trade } from '@tapelog/core';
import { expect, it } from 'vitest';
import { Ingest } from '../feed/Ingest.ts';
import { market } from '../testing/market.ts';
import { openMemory } from '../testing/openMemory.ts';
import { copiesOf, storeAll } from '../testing/storeAll.ts';
import { makeTrades } from '../testing/trades.ts';
import { cleanBefore } from './cleanBefore.ts';
import type { Storage } from './Storage.ts';

const CUT = 1.5 * DAY;
const END = 4 * DAY;
/** The first minutes of every hour: rows in each portion, and quick to store several times. */
const trades = makeTrades(3).filter(({ ts }) => ts % HOUR < 6 * MINUTE);

/** Runs a cleaning for at most `steps` portions. Returns how many it made and how often the segments were cut. */
function clean(storage: Storage, ts: number, { id = 0, steps = Infinity } = {}) {
  const result = { steps: 0, cuts: 0 };
  const cleaning = cleanBefore(storage, id, ts, () => {
    result.cuts += 1;
  });
  while (result.steps < steps && !cleaning.next().done) result.steps += 1;
  return result;
}

/** Everything stored of a market in the period, with the volumes of each hour apart. */
const dump = (storage: Storage, fromTs: number, toTs: number, id = 0) => ({
  bars: storage.bars.range(id, fromTs, toTs),
  volumes: Array.from({ length: Math.ceil((toTs - fromTs) / HOUR) }, (_, hour) =>
    storage.bars.volumes(id, fromTs + hour * HOUR, fromTs + (hour + 1) * HOUR, 1),
  ),
  series: storage.series.between(id, fromTs, toTs),
  ranks: storage.ranks.range(id, fromTs, toTs),
});
const dumpAll = (storage: Storage, id = 0) => ({
  segments: storage.segments.list(id),
  ...dump(storage, 0, END, id),
});

/** One trade a time, without series: only the rows and segments matter. */
function store(storage: Storage, times: number[], id = 0) {
  const ingest = new Ingest({ storage, market: { ...market, id } });
  times.forEach((ts, i) => {
    const trade: Trade = { id: ts + i, ts, price: 50_000, qty: 1, side: 1 };
    ingest.push(trade);
  });
  ingest.commit(true);
}

const addSegment = (storage: Storage, fromHour: number, toHour: number) =>
  storage.segments.add(0, {
    firstId: fromHour,
    lastId: toHour,
    fromTs: fromHour * HOUR,
    toTs: toHour * HOUR,
  });

it('keeps everything after the time as it was', () => {
  const storage = storeAll(trades);
  const kept = dump(storage, CUT, END);
  expect(kept.bars.length).toBeGreaterThan(100);
  expect(kept.series.length).toBeGreaterThan(100);
  expect(kept.ranks.length).toBeGreaterThan(100);

  expect(clean(storage, CUT).cuts).toBe(1);
  expect(dump(storage, CUT, END)).toEqual(kept);
  expect(storage.bars.firstTs(0)).toBeGreaterThanOrEqual(CUT);
  expect(storage.series.firstTs(0)).toBeGreaterThanOrEqual(CUT);
  expect(storage.ranks.range(0, 0, CUT)).toEqual([]);
  expect(storage.bars.range(0, 0, CUT)).toEqual([]);
  expect(storage.bars.volumes(0, 0, CUT, 1)).toEqual([]);
  expect(storage.segments.list(0)).toEqual([
    { id: 1, firstId: 1000, lastId: trades.at(-1)!.id, fromTs: CUT, toTs: trades.at(-1)!.ts },
  ]);
});

it('ends the same when it was stopped after any portion', () => {
  const copy = copiesOf(trades);
  const whole = copy();
  const { steps } = clean(whole, CUT);
  expect(steps).toBe(36); // an hour each
  const expected = dumpAll(whole);
  for (let stopped = 0; stopped <= steps; stopped++) {
    const storage = copy();
    expect(clean(storage, CUT, { steps: stopped }).steps).toBe(stopped);
    // Each portion takes the oldest hour left.
    if (stopped) expect(storage.bars.firstTs(0)).toBeGreaterThanOrEqual(stopped * HOUR);
    expect(storage.bars.firstTs(0)).toBeLessThan((stopped + 1) * HOUR);
    clean(storage, CUT);
    expect(dumpAll(storage)).toEqual(expected);
    storage.close();
  }
});

it('takes no steps for time without rows', () => {
  const storage = openMemory();
  store(storage, [0, 30 * HOUR, 40 * HOUR]);
  expect(clean(storage, 36 * HOUR).steps).toBe(2);
  expect(storage.bars.firstTs(0)).toBe(40 * HOUR);
  expect(clean(storage, 36 * HOUR)).toEqual({ steps: 0, cuts: 0 });
  expect(clean(openMemory(), 36 * HOUR)).toEqual({ steps: 0, cuts: 0 });
});

it('cuts the segment that spans the time and deletes those before it', () => {
  const storage = openMemory();
  addSegment(storage, 0, 1);
  const spanning = addSegment(storage, 2, 40);
  const last = addSegment(storage, 41, 60);
  expect(clean(storage, 36 * HOUR).cuts).toBe(1);
  expect(storage.segments.list(0)).toEqual([
    { id: spanning, firstId: 2, lastId: 40, fromTs: 36 * HOUR, toTs: 40 * HOUR },
    { id: last, firstId: 41, lastId: 60, fromTs: 41 * HOUR, toTs: 60 * HOUR },
  ]);
  expect(storage.segments.cutBefore(0, 36 * HOUR)).toBe(false);
});

it('keeps a segment that ends at the time itself, as its last trade is kept', () => {
  const storage = openMemory();
  const ending = addSegment(storage, 0, 36);
  const last = addSegment(storage, 41, 60);
  clean(storage, 36 * HOUR);
  expect(storage.segments.list(0).map(({ id, fromTs }) => [id, fromTs])).toEqual([
    [ending, 36 * HOUR],
    [last, 41 * HOUR],
  ]);
});

it('never deletes the last segment', () => {
  const storage = openMemory();
  const id = addSegment(storage, 0, 1);
  expect(clean(storage, 36 * HOUR).cuts).toBe(1);
  const left = { id, firstId: 0, lastId: 1, fromTs: HOUR, toTs: HOUR };
  expect(storage.segments.list(0)).toEqual([left]);
  expect(storage.segments.cutBefore(0, 36 * HOUR)).toBe(false);

  const next = { firstId: 50, lastId: 50, fromTs: 50 * HOUR, toTs: 50 * HOUR };
  storage.save(0, { trades: next, bars: [], cells: [], series: [], ranks: [] }, id);
  expect(storage.segments.list(0)).toEqual([{ ...left, lastId: 50, toTs: 50 * HOUR }]);
});

it('deletes the older segments when all of them end before the time', () => {
  const storage = openMemory();
  addSegment(storage, 0, 1);
  const last = addSegment(storage, 2, 3);
  clean(storage, 36 * HOUR);
  expect(storage.segments.list(0)).toEqual([
    { id: last, firstId: 2, lastId: 3, fromTs: 3 * HOUR, toTs: 3 * HOUR },
  ]);
});

it('leaves the other markets alone', () => {
  const storage = openMemory();
  for (const id of [0, 1]) store(storage, [0, HOUR, 40 * HOUR], id);
  const before = dumpAll(storage, 1);
  expect(before.series).toHaveLength(2); // the first trade has no price before it
  clean(storage, 36 * HOUR);
  expect(storage.series.between(0, 0, 36 * HOUR)).toEqual([]);
  expect(storage.ranks.range(0, 0, 36 * HOUR)).toEqual([]);
  expect(dumpAll(storage, 1)).toEqual(before);
});

it('rounds the time down to a whole minute', () => {
  const storage = openMemory();
  const cut = 36 * HOUR;
  store(storage, [cut - SECOND, cut, cut + 10 * SECOND, cut + MINUTE]);
  const kept = dump(storage, cut, END);
  clean(storage, cut + 30 * SECOND);
  expect(dump(storage, cut, END)).toEqual(kept);
  expect(storage.bars.firstTs(0)).toBe(cut);
  expect(storage.segments.list(0)[0]!.fromTs).toBe(cut);
});

it('deletes the rank entries of a stopped ticker that has no other rows left, stopped after any portion', () => {
  const kept = [CUT, CUT + 1];
  const times = [0, HOUR - 1, HOUR, 5 * HOUR, CUT - 1, ...kept];
  const steps = 4; // the hours from 0, 1 h and 5 h, and the last millisecond
  for (let stopped = 0; stopped <= steps; stopped++) {
    const storage = openMemory();
    const timesOf = (id: number) => storage.ranks.range(id, 0).map(({ knownTs }) => knownTs);
    const entries = times.map(
      (knownTs) => ({ knownTs, side: 1, size: 1, effect: 0, sizeClass: 0 }) as const,
    );
    for (const id of [0, 1]) storage.ranks.add(id, entries);

    expect(clean(storage, CUT, { steps: stopped }).steps).toBe(stopped);
    expect(timesOf(0)).toEqual(times.slice([0, 2, 3, 4, 5][stopped]));
    expect(clean(storage, CUT).steps).toBe(steps - stopped);
    expect(timesOf(0)).toEqual(kept);
    expect(timesOf(1)).toEqual(times);
    storage.close();
  }
});

// Rank entries keep their own shorter time (docs/designs/2026-12-27-keep-seven-days.md, Deleting).
it('deletes series beside which no bar or rank entry is left, but not one known at the time itself', () => {
  const storage = openMemory();
  const base = { market: 0, side: 1, startTs: 0, priceBefore: 1, lastPrice: 1 } as const;
  const ranks = { sizeRank: null, efficiency: null, label: null };
  const later = { ret10: null, ret60: null, ret300: null, revertedTs: null };
  const row = { ...base, usd: 1, trades: 1, effectBps: 0, ...ranks, ...later };
  storage.series.add([0, 5 * HOUR, CUT - 1, CUT, CUT + 1].map((knownTs) => ({ ...row, knownTs })));

  clean(storage, CUT);
  expect(storage.series.between(0, 0, END).map(({ knownTs }) => knownTs)).toEqual([CUT, CUT + 1]);
});
