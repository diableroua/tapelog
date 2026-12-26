import { DAY } from '@tapelog/core';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { clock, freezeClock, idle } from '../testing/clock.ts';
import {
  all,
  at,
  buildOnePass,
  expectAlmostAll,
  isRanked,
  passHours,
  push,
  waitAttempts,
  withShortHoles,
} from '../testing/failingFeed.ts';
import { openMemory } from '../testing/openMemory.ts';
import { afterShortPause } from '../testing/trades.ts';

/** How long ranking waits for a hole that cannot be loaded, and which attempts count for which hole. */
vi.setConfig({ testTimeout: 60_000 });

beforeEach(() => {
  freezeClock();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

beforeAll(buildOnePass, 60_000);

it('waits for a short hole for attempts at 0, 30 and 90 s, then ranks across it and keeps trying it', async () => {
  const storage = openMemory();
  const [a, b, end] = [8.2, 8.5, 8.7].map(at) as [number, number, number];
  const c = afterShortPause(all, b);
  const { feed, asked } = withShortHoles(storage, c);
  push(feed, a, b);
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

it('fills a short hole that failed once before ranking goes past it', async () => {
  const storage = openMemory();
  const [a, b, end] = [8.2, 8.5, 8.6].map(at) as [number, number, number];
  const c = afterShortPause(all, b);
  const { feed, state } = withShortHoles(storage, c);
  push(feed, a, b);
  push(feed, c, end);
  await idle(feed);
  state.canFill = true;
  passHours(0.1);
  await idle(feed);
  expect(storage.segments.list(0)).toHaveLength(1);
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
  expectAlmostAll(storage, a, end);
});

it('gives up a long hole even when reconnections and new holes come between the attempts', async () => {
  const storage = openMemory();
  const [a, b, c, d] = [8.2, 8.5, 8.6, 9.7].map(at) as [number, number, number, number];
  const { feed, asked } = withShortHoles(storage, c); // this one is long
  push(feed, a, b);
  push(feed, c, d);
  await idle(feed);
  for (let i = 1; i <= 8 && storage.ranks.firstUnrankedTs(0) !== null; i++) {
    feed.isConnected = false;
    feed.isConnected = true;
    const next = at(9.7 + i * 0.01);
    push(feed, next, next + 100); // a new hole, filled at once
    passHours(0.3);
    await idle(feed);
  }
  expect(asked().length).toBeGreaterThanOrEqual(5);
  expect(asked().at(-1)! - asked()[0]!).toBeGreaterThanOrEqual(3600_000);
  expect(storage.segments.list(0)).toHaveLength(2);
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
  expect(feed.status().error).toBeNull();
});

it('counts an attempt once even when settling fails after loading', async () => {
  const storage = openMemory();
  const [a, b, c, d] = [8.2, 8.5, 8.6, 9.7].map(at) as [number, number, number, number];
  const { feed, asked } = withShortHoles(storage, c); // this one is long
  vi.spyOn(storage.series, 'firstUnsettledTs').mockImplementation(() => {
    throw new Error('database is locked');
  });
  push(feed, a, b);
  push(feed, c, d);
  await idle(feed);
  for (let i = 0; i < 3; i++) {
    passHours(0.6); // more than an hour in all
    await idle(feed);
  }
  expect(asked()).toHaveLength(4);
  expect(storage.ranks.firstUnrankedTs(0)).not.toBeNull(); // 4 failures, not 8
  passHours(0.6);
  await idle(feed);
  expect(asked()).toHaveLength(5);
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
});

for (const by of ['an interruption', 'a failed save']) {
  it(`gives a short hole after ${by} its own attempts while an older one is waited for`, async () => {
    const storage = openMemory();
    const [a, b, d, end] = [8.2, 8.5, 8.6, 8.7].map(at) as [number, number, number, number];
    const c = afterShortPause(all, b);
    const e = d + 3; // the trades from d to e are lost
    expect(all[c]!.ts - all[b - 1]!.ts + all[e]!.ts - all[d - 1]!.ts).toBeLessThanOrEqual(300_000);
    const { feed, asked } = withShortHoles(storage, c, e);
    push(feed, a, b);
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
  const storage = openMemory();
  const [a, b, c, d, end] = [8.2, 8.5, 8.6, 8.7, 8.8].map(at) as [
    number,
    number,
    number,
    number,
    number,
  ];
  const e = d + 3;
  const { feed, asked } = withShortHoles(storage, c, e); // the first one is long
  push(feed, a, b);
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

it('gives up a long hole and passes a short one behind it after its own 3 attempts', async () => {
  const storage = openMemory();
  const [a, b, c] = [8.2, 8.5, 8.6].map(at) as [number, number, number];
  const d = all.findIndex(
    (t, i) => t.ts > all[c]!.ts + DAY - 60_000 && t.ts - all[i - 1]!.ts > 500,
  );
  const e = afterShortPause(all, d); // 24 h after the long hole, so it is short
  const end = at(9.7);
  const { feed, asked } = withShortHoles(storage, c, e);
  push(feed, a, b);
  push(feed, c, d);
  for (let i = 0; i < 6; i++) {
    passHours(0.3);
    await idle(feed);
  }
  expect(asked(c)).toHaveLength(6); // enough to give it up, but 24 h after it are not stored yet
  push(feed, e, end);
  await waitAttempts(storage, feed, () => asked(e), 3);
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
  expect(storage.segments.list(0)).toHaveLength(3);
});

it('does not hold back a short hole for a new one that is filled at once', async () => {
  const storage = openMemory();
  const [a, b, d, end] = [8.2, 8.5, 8.6, 8.7].map(at) as [number, number, number, number];
  const c = afterShortPause(all, b);
  const { feed, asked } = withShortHoles(storage, c);
  push(feed, a, b);
  push(feed, c, d);
  await waitAttempts(storage, feed, asked, 2);
  push(feed, d + 3, end); // a hole the exchange fills
  await waitAttempts(storage, feed, asked, 3);
  expect(storage.segments.list(0)).toHaveLength(2);
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
});
