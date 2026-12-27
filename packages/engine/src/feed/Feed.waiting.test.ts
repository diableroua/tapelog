import { MINUTE } from '@tapelog/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clock, freezeClock, idle } from '../testing/clock.ts';
import {
  LIVE,
  NOW,
  afterBreak,
  all,
  at,
  countTrades,
  expectAlmostAll,
  isRanked,
  passHours,
  push,
  recorded,
  resume,
  waitAttempts,
  withShortHoles,
} from '../testing/failingFeed.ts';
import { afterShortPause } from '../testing/trades.ts';

/** How long ranking waits for a hole that cannot be loaded, and which attempts count for which hole. */
vi.setConfig({ testTimeout: 60_000 });

beforeEach(() => {
  freezeClock(NOW);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

it('waits for a short hole for attempts at 0, 30 and 90 s, then ranks across it and keeps trying it', async () => {
  const storage = recorded();
  const end = at(1.15);
  const c = afterShortPause(all, LIVE);
  const { feed, asked } = withShortHoles(storage, c);
  push(feed, c, end);
  await idle(feed);
  expect(feed.status().error).toBeNull(); // a short hole is not an error
  await waitAttempts(storage, feed, asked, 3);
  expect(asked()).toEqual([0, 30_000, 90_000]);
  // Right after the third: no new warm-up, the series right after the hole are ranked.
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
  expect(storage.segments.list(0)).toHaveLength(2);
  expect(isRanked(storage, all[c]!.ts, all[c]!.ts + 3600_000)).toBe(true);
  expectAlmostAll(storage, c, end);
  expect(feed.status().error).toBeNull();
  passHours(1);
  await idle(feed);
  expect(asked()).toHaveLength(4);
});

it('ranks across a hole of 40 min after 3 failed attempts with a new warm-up, and still fills it later', async () => {
  const storage = recorded();
  const [d, end] = [1.1, 1.11].map(at) as [number, number];
  const c = afterBreak(LIVE, 40 * MINUTE);
  const { feed, state, asked } = withShortHoles(storage, c);
  push(feed, c, d);
  await idle(feed);
  expect(feed.status().error).toBe('Cannot fill a gap: no trades'); // series wait for it
  await waitAttempts(storage, feed, asked, 3);
  expect(asked()).toEqual([0, 30_000, 90_000]);
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
  expect(storage.segments.list(0)).toHaveLength(2);
  expect(feed.status().error).toBeNull(); // nothing waits for it now: it shows as a gap
  const meanwhile = storage.series.since(0, all[c]!.ts);
  expect(meanwhile.length).toBeGreaterThan(20);
  expect(meanwhile.every((row) => row.sizeRank === null)).toBe(true);

  state.canFill = true;
  passHours(1);
  await idle(feed);
  expect(storage.segments.list(0)).toHaveLength(1);
  expect(countTrades(storage)).toBe(d); // every trade before d
  expect(isRanked(storage, all[LIVE]!.ts, all[c - 1]!.ts)).toBe(true);
  resume(feed, d, end);
  await idle(feed);
  expect(isRanked(storage, all[d]!.ts, all[end]!.ts)).toBe(true);
  // What ranking passed stays as it was.
  const passed = storage.series.since(0, all[c]!.ts).filter((row) => row.knownTs < all[d - 1]!.ts);
  expect(passed.every((row) => row.sizeRank === null)).toBe(true);
});

it('fills a short hole that failed once before ranking goes past it', async () => {
  const storage = recorded();
  const end = at(1.15);
  const c = afterShortPause(all, LIVE);
  const { feed, state } = withShortHoles(storage, c);
  push(feed, c, end);
  await idle(feed);
  state.canFill = true;
  passHours(0.1);
  await idle(feed);
  expect(storage.segments.list(0)).toHaveLength(1);
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
  expectAlmostAll(storage, LIVE, end);
});

it('counts 3 failures of a hole even when reconnections and new holes come between the attempts', async () => {
  const storage = recorded();
  const c = afterBreak(LIVE, 40 * MINUTE);
  const { feed, asked } = withShortHoles(storage, c);
  push(feed, c, at(1.1));
  await idle(feed);
  for (let i = 1; i <= 8 && storage.ranks.firstUnrankedTs(0) !== null; i++) {
    feed.isConnected = false;
    feed.isConnected = true;
    const next = at(1.1 + i * 0.01);
    push(feed, next, next + 100); // a new hole, filled at once
    passHours(0.3);
    await idle(feed);
  }
  expect(asked()).toHaveLength(3);
  expect(storage.segments.list(0)).toHaveLength(2);
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
  expect(feed.status().error).toBeNull();
});

it('counts an attempt once even when settling fails after loading', async () => {
  const storage = recorded();
  const c = afterBreak(LIVE, 40 * MINUTE);
  const { feed, asked } = withShortHoles(storage, c);
  vi.spyOn(storage.series, 'firstUnsettledTs').mockImplementation(() => {
    throw new Error('database is locked');
  });
  push(feed, c, at(1.1));
  await idle(feed);
  passHours(0.6);
  await idle(feed);
  expect(asked()).toHaveLength(2);
  expect(storage.ranks.firstUnrankedTs(0)).not.toBeNull(); // 2 failures, not 4
  passHours(0.6);
  await idle(feed);
  expect(asked()).toHaveLength(3);
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
});

for (const by of ['an interruption', 'a failed save']) {
  it(`gives a short hole after ${by} its own attempts while an older one is waited for`, async () => {
    const storage = recorded();
    const [d, end] = [1.08, 1.11].map(at) as [number, number];
    const c = afterShortPause(all, LIVE);
    const e = d + 3; // the trades from d to e are lost
    expect(all[c]!.ts - all[LIVE - 1]!.ts + all[e]!.ts - all[d - 1]!.ts).toBeLessThanOrEqual(
      300_000,
    );
    const { feed, asked } = withShortHoles(storage, c, e);
    push(feed, c, d);
    await waitAttempts(storage, feed, asked, 2);
    if (by === 'an interruption') push(feed, e, end);
    else {
      for (let i = d; i < e; i++) feed.push(all[i]!, true);
      vi.spyOn(storage, 'save').mockImplementationOnce(() => {
        throw new Error('database is locked');
      });
      feed.flush();
      for (let i = e; i < end; i++) feed.push(all[i]!, true);
    }
    await waitAttempts(storage, feed, () => asked(e), 3);
    expect(asked().length).toBeGreaterThanOrEqual(5); // the older hole had 3 long before
    expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
    expect(storage.segments.list(0)).toHaveLength(3);
  });
}

it('tries again at 0, 30 and 90 s after a new short hole, even when attempts had slowed down to 30 min', async () => {
  const storage = recorded();
  const [d, end] = [1.1, 1.11].map(at) as [number, number];
  const c = afterBreak(LIVE, 40 * MINUTE);
  const e = d + 3;
  const { feed, asked } = withShortHoles(storage, c, e);
  push(feed, c, d);
  for (let i = 0; i < 10; i++) {
    passHours(0.5);
    await idle(feed);
  }
  push(feed, e, end); // a new short hole from d to e
  const startMs = clock.passedMs;
  await idle(feed);
  await waitAttempts(storage, feed, () => asked(e), 3);
  expect(asked(e).map((ms) => ms - startMs)).toEqual([0, 30_000, 90_000]);
});

it('passes a hole of 40 min and one behind it, each after its own 3 attempts', async () => {
  const storage = recorded();
  const [d, end] = [1.1, 1.12].map(at) as [number, number];
  const c = afterBreak(LIVE, 40 * MINUTE);
  const e = afterShortPause(all, d);
  const { feed, asked } = withShortHoles(storage, c, e);
  push(feed, c, d);
  for (let i = 0; i < 6; i++) {
    passHours(0.3);
    await idle(feed);
  }
  expect(asked(c)).toHaveLength(6);
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
  push(feed, e, end);
  await waitAttempts(storage, feed, () => asked(e), 3);
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
  expect(storage.segments.list(0)).toHaveLength(3);
});

it('does not hold back a short hole for a new one that is filled at once', async () => {
  const storage = recorded();
  const [d, end] = [1.08, 1.11].map(at) as [number, number];
  const c = afterShortPause(all, LIVE);
  const { feed, asked } = withShortHoles(storage, c);
  push(feed, c, d);
  await waitAttempts(storage, feed, asked, 2);
  push(feed, d + 3, end); // a hole the exchange fills
  await waitAttempts(storage, feed, asked, 3);
  expect(storage.segments.list(0)).toHaveLength(2);
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
});
