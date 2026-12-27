import { DAY, MINUTE, type Trade } from '@tapelog/core';
import { afterEach, expect, it, vi } from 'vitest';
import { HoleWriter } from '../feed/HoleWriter.ts';
import { Ingest } from '../feed/Ingest.ts';
import { cleanBefore, type Storage } from '../storage/index.ts';
import { market } from '../testing/market.ts';
import { openMemory } from '../testing/openMemory.ts';
import { BarCache } from './BarCache.ts';
import { RECENT_MS } from './types.ts';

afterEach(() => vi.useRealTimers());

/** Trades at the given times, with prices that differ from trade to trade. */
const trades = (firstId: number, times: number[]): Trade[] =>
  times.map((ts, i) => ({
    id: firstId + i,
    ts,
    price: 50_000 + ((firstId + i) % 7) * 10,
    qty: 1,
    side: 1,
  }));

/** The bars of each part of the period. */
const barsOf = (cache: BarCache, fromTs: number, toTs: number) =>
  cache.parts(0, fromTs, toTs).map((part) => [...part]);

/** Bars as a cache that has never seen the database before would give them. */
const fresh = (storage: Storage, fromTs: number, toTs: number) =>
  barsOf(new BarCache(storage), fromTs, toTs);

/** A live segment from 0 s and one second of trades a second for 10 s. */
function liveMarket() {
  const storage = openMemory();
  const live = new Ingest({ storage, market });
  for (const trade of trades(1, [0, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 9100]))
    live.push(trade);
  live.commit();
  return { storage, live };
}

it('gives the same bars as a fresh read while live trades extend the last second and add new ones', () => {
  const { storage, live } = liveMarket();
  const cache = new BarCache(storage);
  expect(barsOf(cache, 0, 60_000)).toEqual(fresh(storage, 0, 60_000));
  expect(barsOf(cache, 0, 60_000)[0]!.at(-1)).toEqual({
    ts: 9000,
    open: 50_030,
    high: 50_040,
    low: 50_030,
    close: 50_040,
  });

  // More trades in the last stored second change its bar; then new seconds come.
  for (const trade of trades(100, [9500, 9600, 10_000, 11_000])) live.push(trade);
  live.commit();
  const parts = barsOf(cache, 2000, 60_000);
  expect(parts).toEqual(fresh(storage, 2000, 60_000));
  expect(parts[0]!.find((bar) => bar.ts === 9000)).toEqual({
    ts: 9000,
    open: 50_030,
    high: 50_040,
    low: 50_020,
    close: 50_030,
  });
  expect(parts[0]!.at(-1)!.ts).toBe(11_000);
});

it('reads only the seconds from the last cached one when the period is polled', () => {
  const { storage, live } = liveMarket();
  const cache = new BarCache(storage);
  barsOf(cache, 0, 60_000);
  for (const trade of trades(100, [10_000, 11_000])) live.push(trade);
  live.commit();
  const range = vi.spyOn(storage.bars, 'range');
  barsOf(cache, 1000, 60_000);
  expect(range.mock.calls).toEqual([[0, 9000, Number.MAX_SAFE_INTEGER]]);
});

it('reads everything again when a hole is filled after the bars were kept', () => {
  const storage = openMemory();
  const before = new Ingest({ storage, market });
  for (const trade of trades(1, [0, 1000, 2000])) before.push(trade);
  before.commit(true);
  const live = new Ingest({ storage, market });
  for (const trade of trades(50, [6000, 7000, 8000])) live.push(trade);
  live.commit();
  const cache = new BarCache(storage);
  expect(barsOf(cache, 0, 60_000).map((part) => part.map((bar) => bar.ts))).toEqual([
    [0, 1000, 2000],
    [6000, 7000, 8000],
  ]);

  // As HistoryLoader fills it: the trades continue the left segment, which is then joined to the right one.
  const [left, right] = storage.segments.list(0);
  const writer = new HoleWriter({
    storage,
    market,
    hole: { left, right: right! },
    fromTs: 2000,
    isRanking: false,
  });
  writer.add(trades(4, [3000, 4000, 5000, 6000]));
  storage.segments.join(writer.finish()!, right!.id);
  live.push(trades(53, [9000])[0]!);
  live.commit();

  const parts = barsOf(cache, 0, 60_000);
  expect(parts).toEqual(fresh(storage, 0, 60_000));
  expect(parts.map((part) => part.map((bar) => bar.ts))).toEqual([
    [0, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000],
  ]);
});

it('reads everything again when a hole commit adds trades to the last second of an earlier segment', () => {
  const storage = openMemory();
  const before = new Ingest({ storage, market });
  for (const trade of trades(1, [0, 1000, 2000])) before.push(trade);
  before.commit(true);
  const live = new Ingest({ storage, market });
  for (const trade of trades(50, [6000, 7000, 8000])) live.push(trade);
  live.commit();
  const cache = new BarCache(storage);
  barsOf(cache, 0, 60_000);

  // Later trades of the left segment's last millisecond: its lastId and last bar change, its toTs does not.
  const [left, right] = storage.segments.list(0);
  const writer = new HoleWriter({
    storage,
    market,
    hole: { left, right: right! },
    fromTs: 2000,
    isRanking: false,
  });
  writer.add(trades(4, [2000]));
  writer.finish();
  expect(storage.segments.list(0)[0]).toMatchObject({ toTs: left!.toTs, lastId: 4 });

  const parts = barsOf(cache, 0, 60_000);
  expect(parts).toEqual(fresh(storage, 0, 60_000));
  expect(parts[0]!.at(-1)).toMatchObject({ ts: 2000, close: 50_040 });
});

/** Three segments with holes between them, each of two trades, from 0, 2 and 4 min. */
function threeSegments() {
  const storage = openMemory();
  for (const minute of [0, 2, 4]) {
    const ingest = new Ingest({ storage, market });
    const fromTs = minute * MINUTE;
    for (const trade of trades(minute * 10 + 1, [fromTs, fromTs + 90_000])) ingest.push(trade);
    ingest.commit(true);
  }
  return storage;
}

it.each([
  ['moved the first start', MINUTE, [[90_000], [120_000, 210_000], [240_000, 330_000]]],
  [
    'removed the first segment',
    2 * MINUTE,
    [
      [120_000, 210_000],
      [240_000, 330_000],
    ],
  ],
  ['removed one and moved the next start', 3 * MINUTE, [[210_000], [240_000, 330_000]]],
  ['left a part of the last segment', 5 * MINUTE, [[330_000]]],
])('does not read again after old data was deleted: it %s', (_, cutTs, expected) => {
  const storage = threeSegments();
  const cache = new BarCache(storage);
  barsOf(cache, 0, DAY);
  const range = vi.spyOn(storage.bars, 'range');
  for (const step of cleanBefore(storage, 0, cutTs, () => {})) expect(step).toBeUndefined();
  const parts = barsOf(cache, 0, DAY);
  expect(range.mock.calls).toEqual([[0, 330_000, Number.MAX_SAFE_INTEGER]]); // the last second
  expect(parts.map((part) => part.map((bar) => bar.ts))).toEqual(expected);
  expect(parts).toEqual(fresh(storage, 0, DAY));
});

it('reads again when the first two segments are joined', () => {
  const storage = threeSegments();
  const cache = new BarCache(storage);
  barsOf(cache, 0, DAY);
  const [left, right] = storage.segments.list(0);
  storage.bars.add(0, [{ ts: 100_000, open: 1, high: 1, low: 1, close: 1 }], []);
  storage.segments.join(left!.id, right!.id);
  const parts = barsOf(cache, 0, DAY);
  expect(parts.map((part) => part.map((bar) => bar.ts))).toEqual([
    [0, 90_000, 100_000, 120_000, 210_000],
    [240_000, 330_000],
  ]);
});

it('reads a longer period again and drops seconds before a later start', () => {
  const { storage } = liveMarket();
  const cache = new BarCache(storage);
  expect(barsOf(cache, 5000, 60_000)).toEqual(fresh(storage, 5000, 60_000));
  expect(barsOf(cache, 0, 60_000)).toEqual(fresh(storage, 0, 60_000));
  expect(barsOf(cache, 7000, 60_000)).toEqual(fresh(storage, 7000, 60_000));
});

it('reads a period that ends before the latest data without keeping it', () => {
  const { storage } = liveMarket();
  const cache = new BarCache(storage);
  expect(barsOf(cache, 1000, 4000).map((part) => part.map((bar) => bar.ts))).toEqual([
    [1000, 2000, 3000],
  ]);
  const range = vi.spyOn(storage.bars, 'range');
  barsOf(cache, 1000, 60_000);
  expect(range).toHaveBeenCalledWith(0, 1000, Number.MAX_SAFE_INTEGER);
});

it('reads a period longer than a week each time', () => {
  const { storage } = liveMarket();
  const cache = new BarCache(storage);
  const range = vi.spyOn(storage.bars, 'range');
  const fromTs = 9000 - 9 * DAY;
  expect(barsOf(cache, fromTs, 60_000)).toEqual(barsOf(cache, fromTs, 60_000));
  expect(range.mock.calls).toEqual([
    [0, fromTs, 60_000],
    [0, fromTs, 60_000],
  ]);
});

it('forgets the markets no longer shown', () => {
  const { storage } = liveMarket();
  const cache = new BarCache(storage);
  barsOf(cache, 0, 60_000);
  cache.keepOnly([1]);
  const range = vi.spyOn(storage.bars, 'range');
  barsOf(cache, 0, 60_000);
  expect(range).toHaveBeenCalledWith(0, 0, Number.MAX_SAFE_INTEGER);
});

it('keeps the bars from the earliest start asked for recently, so a day polled between weeks reads only new seconds', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const { storage } = liveMarket();
  const cache = new BarCache(storage);
  const expected = new Map([0, 5000].map((fromTs) => [fromTs, fresh(storage, fromTs, 60_000)]));
  barsOf(cache, 0, 60_000); // the longer period
  const range = vi.spyOn(storage.bars, 'range');
  for (const fromTs of [5000, 0, 5000, 0]) {
    vi.setSystemTime(Date.now() + RECENT_MS / 2);
    expect(barsOf(cache, fromTs, 60_000)).toEqual(expected.get(fromTs));
  }
  expect(range.mock.calls.map(([, fromTs]) => fromTs)).toEqual([9000, 9000, 9000, 9000]); // the last second

  // Asked for no longer: its bars are dropped, and it is read again when asked for later.
  vi.setSystemTime(Date.now() + RECENT_MS + 1);
  barsOf(cache, 5000, 60_000);
  range.mockClear();
  barsOf(cache, 0, 60_000);
  expect(range).toHaveBeenCalledWith(0, 0, Number.MAX_SAFE_INTEGER);
});

it('forgets the market asked for least recently when its bars are over the budget', () => {
  const storage = openMemory();
  for (const id of [0, 1, 2]) {
    const ingest = new Ingest({ storage, market: { ...market, id } });
    for (const trade of trades(1, [0, 1000, 2000, 3000])) ingest.push(trade);
    ingest.commit();
  }
  const cache = new BarCache(storage, 8); // two markets of four bars
  for (const id of [0, 1, 0, 2]) cache.parts(id, 0, 60_000);
  const range = vi.spyOn(storage.bars, 'range');
  for (const id of [0, 2, 1]) cache.parts(id, 0, 60_000);
  // 0 and 2 read only their last second; 1, asked for before them, was dropped and is read whole.
  expect(range.mock.calls.map(([id, fromTs]) => [id, fromTs])).toEqual([
    [0, 3000],
    [2, 3000],
    [1, 0],
  ]);
});
