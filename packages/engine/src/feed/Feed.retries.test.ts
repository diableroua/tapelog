import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clock, freezeClock, idle } from '../testing/clock.ts';
import { all, at, passHours, push, waitAttempts, withShortHoles } from '../testing/failingFeed.ts';
import { openMemory } from '../testing/openMemory.ts';
import { afterShortPause } from '../testing/trades.ts';
import type { Feed } from './Feed.ts';

/** Which failed attempts are counted and how the delay between attempts grows. */
vi.setConfig({ testTimeout: 60_000 });

beforeEach(() => {
  freezeClock();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

it('does not count an attempt for a hole that a failed save makes meanwhile', async () => {
  const storage = openMemory();
  const [a, b, d, end] = [8.2, 8.5, 8.6, 8.7].map(at) as [number, number, number, number];
  const c = afterShortPause(all, b);
  const e = d + 3;
  expect(all[c]!.ts - all[b - 1]!.ts + all[e]!.ts - all[d - 1]!.ts).toBeLessThanOrEqual(300_000);
  const { feed, state, asked } = withShortHoles(storage, c, e);
  push(feed, a, b);
  push(feed, c, d);
  await waitAttempts(storage, feed, asked, 2);
  let madeMs = 0;
  state.onAsk = () => {
    state.onAsk = () => {};
    madeMs = clock.passedMs;
    for (let i = d; i < e; i++) feed.push(all[i]!, true);
    vi.spyOn(storage, 'save').mockImplementationOnce(() => {
      throw new Error('database is locked');
    });
    feed.flush();
    for (let i = e; i < end; i++) feed.push(all[i]!, true);
  };
  await waitAttempts(storage, feed, asked, 3); // the hole from d to e is made during this attempt
  expect(asked(e)[0]).toBe(madeMs); // tried as soon as the attempt ends
  await waitAttempts(storage, feed, () => asked(e), 3);
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
});

it('slows attempts down when ranking fails, without asking for holes every 30 s', async () => {
  const storage = openMemory();
  const [a, b, end] = [8.2, 8.5, 8.6].map(at) as [number, number, number];
  const c = afterShortPause(all, b);
  const { feed, asked } = withShortHoles(storage, c);
  vi.spyOn(storage.series, 'firstUnsettledTs').mockImplementation(() => {
    throw new Error('database is locked');
  });
  push(feed, a, b);
  push(feed, c, end);
  for (let i = 0; i < 240; i++) {
    clock.passedMs += 30_000;
    await idle(feed);
  }
  expect(feed.status().error).toBe('Cannot rank history: database is locked');
  expect(asked().length).toBeLessThanOrEqual(12); // 2 h
});

it('does not count a failure to store, nor one after some trades were stored', async () => {
  const storage = openMemory();
  const [a, b, end] = [8.2, 8.5, 8.6].map(at) as [number, number, number];
  const c = afterShortPause(all, b);
  const { feed, state, asked } = withShortHoles(storage, c);
  push(feed, a, b);
  push(feed, c, end);
  state.isPartial = true; // stores 5 trades, then fails
  await waitAttempts(storage, feed, asked, 3);
  state.isPartial = false;
  await waitAttempts(storage, feed, asked, 4);
  const hole = storage.segments.list(0)[1]!.firstId;
  const save = storage.save.bind(storage);
  vi.spyOn(storage, 'save').mockImplementation((...args) => {
    if (
      storage.segments.list(0)[1]?.firstId === hole &&
      args[2] === storage.segments.list(0)[0]!.id
    ) {
      throw new Error('disk full');
    }
    return save(...args);
  });
  state.canFill = true;
  await waitAttempts(storage, feed, asked, 6);
  expect(feed.status().error).toContain('disk full');
  vi.mocked(storage.save).mockRestore();
  state.canFill = false;
  // Series wait until the 8th attempt, the third failure counted: the 4th, 7th and 8th.
  await waitAttempts(storage, feed, asked, 8);
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
});

it('counts a failure when only trades of the second shared with the stored ones came: none were stored', async () => {
  const storage = openMemory();
  const [a, b, end] = [8.2, 8.5, 8.6].map(at) as [number, number, number];
  const c = afterShortPause(all, b);
  const { feed, state, asked } = withShortHoles(storage, c);
  state.isJoinOnly = true;
  push(feed, a, b);
  push(feed, c, end);
  await idle(feed);
  await waitAttempts(storage, feed, asked, 3);
  expect(asked()).toEqual([0, 30_000, 90_000]);
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
  expect(storage.segments.list(0)).toHaveLength(2); // nothing of the hole was stored
  while (asked().length < 4) {
    clock.passedMs += 10_000;
    await idle(feed);
  }
  expect(asked()[3]! - asked()[2]!).toBe(120_000); // 30 s doubled twice: the attempts back off
});

/** Steps of 10 s until `count` more attempts were asked for. Returns the time between them. */
async function gapsOf(feed: Feed, asked: () => number[], count: number) {
  const from = asked().length - 1;
  while (asked().length <= from + count) {
    clock.passedMs += 10_000;
    await idle(feed);
  }
  const tried = asked().slice(from);
  return tried.slice(1).map((ms, i) => ms - tried[i]!);
}

it('tries a hole that keeps failing 30 s after its first failure, doubling up to 30 min and no longer', async () => {
  // Spec, Loading: attempts follow the waited-for hole with the fewest failures, 30 s after its first failure,
  // doubling up to 30 min. The hole is long and less than 24 h after it are stored, so it is never given up.
  const storage = openMemory();
  const [a, b, c, end] = [8.2, 8.5, 8.6, 8.7].map(at) as [number, number, number, number];
  const { feed, asked } = withShortHoles(storage, c);
  push(feed, a, b);
  push(feed, c, end);
  await idle(feed);
  expect(asked()).toEqual([0]);
  // Every delay is a multiple of 30 s, so steps of 30 s meet each attempt on time.
  while (asked().length < 9) {
    clock.passedMs += 30_000;
    await idle(feed);
  }
  const seconds = asked()
    .slice(1)
    .map((ms, i) => (ms - asked()[i]!) / 1000);
  expect(seconds).toEqual([30, 60, 120, 240, 480, 960, 1800, 1800]);
});

it('slows down attempts while storing fails, and from the start after an attempt without such errors', async () => {
  const storage = openMemory();
  const [a, b, end] = [8.2, 8.5, 8.6].map(at) as [number, number, number];
  const c = afterShortPause(all, b);
  const { feed, state, asked } = withShortHoles(storage, c);
  push(feed, a, b);
  push(feed, c, end);
  await idle(feed);
  const [left] = storage.segments.list(0);
  let isFull = true;
  const save = storage.save.bind(storage);
  vi.spyOn(storage, 'save').mockImplementation((...args) => {
    if (isFull && args[2] === left!.id) throw new Error('disk full');
    return save(...args);
  });
  state.canFill = true;
  expect(await gapsOf(feed, asked, 4)).toEqual([30_000, 30_000, 60_000, 120_000]);
  expect(feed.status().error).toContain('disk full');
  isFull = false;
  state.canFill = false; // the exchange fails now
  await gapsOf(feed, asked, 1);
  isFull = true;
  state.canFill = true;
  // 60 s for the two failures of the hole counted, then doubling from 30 s again: 30, 60, 120.
  expect(await gapsOf(feed, asked, 4)).toEqual([60_000, 60_000, 60_000, 120_000]);
});

it('slows down attempts when one hole fails to be stored and another to be loaded', async () => {
  const storage = openMemory();
  const [a, b, d, end] = [8.2, 8.5, 8.6, 8.7].map(at) as [number, number, number, number];
  const c = afterShortPause(all, b);
  const e = d + 3;
  expect(all[c]!.ts - all[b - 1]!.ts + all[e]!.ts - all[d - 1]!.ts).toBeLessThanOrEqual(300_000);
  const { feed, asked } = withShortHoles(storage, e); // the hole before c is given by the exchange
  push(feed, a, b);
  feed.flush();
  const [left] = storage.segments.list(0);
  const save = storage.save.bind(storage);
  vi.spyOn(storage, 'save').mockImplementation((...args) => {
    if (args[2] === left!.id && storage.segments.list(0).length > 1) throw new Error('disk full');
    return save(...args);
  });
  push(feed, c, d);
  push(feed, e, end);
  await idle(feed);
  expect(await gapsOf(feed, () => asked(e), 3)).toEqual([30_000, 60_000, 120_000]);
  expect(storage.segments.list(0)).toHaveLength(3);
});

it('counts only attempts that the connection lasted through, and keeps the count over a reconnection', async () => {
  const storage = openMemory();
  const [a, b, end] = [8.2, 8.5, 8.6].map(at) as [number, number, number];
  const c = afterShortPause(all, b);
  const { feed, state, asked } = withShortHoles(storage, c);
  const attempt = async () => {
    passHours(0.1);
    await idle(feed);
  };
  push(feed, a, b);
  push(feed, c, end);
  feed.isConnected = false;
  for (let i = 0; i < 4; i++) await attempt();
  feed.isConnected = true;
  state.onAsk = () => {
    feed.isConnected = false;
    feed.isConnected = true;
  };
  await attempt(); // the connection broke during this one
  state.onAsk = () => {};
  await attempt();
  await attempt();
  expect(asked()).toHaveLength(7); // only the last two counted
  expect(storage.ranks.firstUnrankedTs(0)).not.toBeNull();
  feed.isConnected = false;
  feed.isConnected = true;
  await waitAttempts(storage, feed, asked, 8);
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull(); // the third counted one
});

it('gives a hole after a failed save its own attempts, without the delay of an old hole', async () => {
  const storage = openMemory();
  const [a, b, d, end] = [8.2, 8.5, 8.6, 8.7].map(at) as [number, number, number, number];
  const c = afterShortPause(all, b);
  const e = d + 3; // the trades from d to e are lost
  expect(all[c]!.ts - all[b - 1]!.ts + all[e]!.ts - all[d - 1]!.ts).toBeLessThanOrEqual(300_000);
  const { feed, asked } = withShortHoles(storage, c, e);
  push(feed, a, b);
  push(feed, c, d);
  await waitAttempts(storage, feed, asked, 3);
  // The old hole is tried every 30 min now
  for (let i = 0; i < 8; i++) {
    passHours(1);
    await idle(feed);
  }
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
  for (let i = d; i < e; i++) feed.push(all[i]!, true);
  vi.spyOn(storage, 'save').mockImplementationOnce(() => {
    throw new Error('database is locked');
  });
  feed.flush();
  for (let i = e; i < end; i++) feed.push(all[i]!, true);
  await idle(feed);
  expect(storage.segments.list(0)).toHaveLength(3);
  const startMs = clock.passedMs;
  await waitAttempts(storage, feed, () => asked(e), 3);
  expect(asked(e).map((ms) => ms - startMs)).toEqual([0, 30_000, 90_000]);
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
});
