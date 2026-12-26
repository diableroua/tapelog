import { setTimeout as sleep } from 'node:timers/promises';
import { DAY } from '@tapelog/core';
import type { Exchange } from '@tapelog/exchanges';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { freezeClock, idle } from '../testing/clock.ts';
import {
  all,
  at,
  buildOnePass,
  countTrades,
  exchange,
  expectAlmostAll,
  keepTrying,
  onePass,
  passHours,
  push,
  start,
} from '../testing/failingFeed.ts';
import { openMemory } from '../testing/openMemory.ts';
import type { Feed } from './Feed.ts';

/** Rare coincidences of errors, interruptions and steps of loading and ranking. */
vi.setConfig({ testTimeout: 60_000 });

beforeEach(() => {
  freezeClock();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

beforeAll(buildOnePass, 60_000);

const never: Exchange['loadHole'] = async function* () {
  await sleep(1e6, undefined, { ref: false });
  yield [];
};

it('loses nothing when saving fails between two steps of ranking', async () => {
  const storage = openMemory();
  const feed = start(storage);
  const [a, b, end] = [8.05, 9, 9.1].map(at) as [number, number, number];
  const { ranks } = storage;
  const next = ranks.next.bind(ranks);
  let hasFailed = false;
  vi.spyOn(ranks, 'next').mockImplementation((...args) => {
    if (!hasFailed) {
      hasFailed = true;
      // Runs right after this step.
      queueMicrotask(() => {
        expect(ranks.firstUnrankedTs(0)).not.toBeNull();
        for (let i = b; i < b + 200; i++) feed.push(all[i]!, true);
        vi.spyOn(storage, 'save').mockImplementationOnce(() => {
          throw new Error('database is locked');
        });
        feed.flush();
        expect(feed.status().error).toContain('database is locked');
      });
    }
    return next(...args);
  });
  push(feed, a, b);
  await idle(feed);
  expect(hasFailed).toBe(true);
  for (let i = b + 200; i < end; i++) feed.push(all[i]!, true);
  await idle(feed);
  expect(storage.segments.list(0)).toHaveLength(1);
  expect(countTrades(storage)).toBe(end); // every trade before end
});

it('sees an interruption that happens just when loading ends', async () => {
  const storage = openMemory();
  const [a, b, c, end] = [8.3, 8.6, 8.61, 8.9].map(at) as [number, number, number, number];
  let isFirst = true;
  const feed: Feed = start(storage, async function* (instrument, hole) {
    yield* exchange.loadHole(instrument, hole);
    if (isFirst) feed.push(all[c]!, false);
    isFirst = false;
  });
  push(feed, a, b);
  await idle(feed);
  for (let i = c + 1; i < end; i++) feed.push(all[i]!, true);
  await idle(feed);
  expect(storage.segments.list(0)).toHaveLength(1);
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
  expectAlmostAll(storage, a, b);
});

it('does not give up a hole after one error, even when 24 h after it are loaded', async () => {
  const storage = openMemory();
  const [a, b, c, end] = [8.01, 8.02, 9.5, 9.6].map(at) as [number, number, number, number];
  const before = start(storage, never);
  push(before, a, b);
  before.close();
  let asked = 0;
  const feed = start(storage, (instrument, hole) => {
    if (++asked === 1) throw new Error('503');
    return exchange.loadHole(instrument, hole);
  });
  // Settling the loaded series is work too: idle() and the interface must see it.
  const firstUnsettledTs = storage.series.firstUnsettledTs.bind(storage.series);
  const busy: (number | null)[] = [];
  vi.spyOn(storage.series, 'firstUnsettledTs').mockImplementation((id) => {
    busy.push(feed.status().loadingTs);
    return firstUnsettledTs(id);
  });
  push(feed, c, end);
  await idle(feed);
  expect(feed.status().error).toContain('503');
  expect(busy.length).toBeGreaterThan(0);
  expect(busy).not.toContain(null);
  expect(storage.segments.list(0)).toHaveLength(1);
  expect(storage.ranks.lastRankedTs(0)).toBeNull();
  passHours(0.1);
  await idle(feed);
  expect(feed.status()).toMatchObject({ error: null, gaps: [{ fromTs: 0, toTs: DAY }] }); // before the history
  expect(storage.segments.list(0)).toMatchObject([{ fromTs: DAY }]);
  expect(countTrades(storage)).toBe(all.slice(0, end).filter((t) => t.ts >= DAY).length);
  expectAlmostAll(storage, at(2.1), at(3));
});

it('does not give up a hole without a connection', async () => {
  const storage = openMemory();
  const feed = start(storage, () => {
    throw new Error('offline');
  });
  push(feed, at(8.1), at(9.2));
  await idle(feed);
  feed.isConnected = false;
  await keepTrying(feed);
  expect(feed.status().error).toContain('offline');
  expect(storage.ranks.lastRankedTs(0)).toBeNull();
  feed.isConnected = true;
  await idle(feed);
  expect(storage.ranks.lastRankedTs(0)).toBeNull(); // counting starts again with the connection
  await keepTrying(feed);
  expect(feed.status().error).toBeNull();
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
});

it('ranks a loaded hole that follows a very short recording', async () => {
  const storage = openMemory();
  const [one, c, end] = [8.2, 8.6, 8.7].map(at) as [number, number, number];
  const before = start(storage, never);
  push(before, one, one + 1);
  before.close();
  let asked = 0;
  const feed = start(storage, (instrument, hole) => {
    if (++asked === 1) throw new Error('503');
    return exchange.loadHole(instrument, hole);
  });
  push(feed, c, end);
  await idle(feed);
  passHours(0.1);
  await idle(feed);
  expect(storage.segments.list(0)).toHaveLength(1);
  expectAlmostAll(storage, one, c);
});

it('ranks series before a permanent hole against their own 24 h', async () => {
  const storage = openMemory();
  const [a, b, c, end] = [8.2, 8.5, 8.6, 9.7].map(at) as [number, number, number, number];
  let failures = 0;
  const feed = start(storage, (instrument, hole) => {
    if (hole.after) {
      failures++;
      throw new Error('no archive');
    }
    return exchange.loadHole(instrument, hole);
  });
  push(feed, a, b);
  push(feed, c, end);
  await idle(feed);
  passHours(2);
  while (failures < 2) await idle(feed);
  await idle(feed);
  expect(storage.ranks.firstUnrankedTs(0)).not.toBeNull(); // failed only twice, the time may have passed in sleep
  await keepTrying(feed);
  expect(storage.segments.list(0)).toHaveLength(2);
  expectAlmostAll(storage, a, b);
  const warm = storage.series.since(0, all[c]!.ts).filter((row) => row.knownTs < all[c]!.ts + DAY);
  expect(warm.length).toBeGreaterThan(100);
  expect(warm.every((row) => row.sizeRank === null)).toBe(true);
  expect(
    storage.series.since(0, all[c]!.ts + DAY + 10_000).every((row) => row.sizeRank !== null),
  ).toBe(true);
});

it('settles the last series before a long interruption', async () => {
  const storage = openMemory();
  const feed = start(storage);
  // The ranker would drop a small series, and the last one is what matters here.
  let last = at(8.25);
  const reference = new Map(
    onePass()
      .series.since(0, 0)
      .map((row) => [row.knownTs, row]),
  );
  while (!reference.has(all[last - 1]!.ts + 50)) {
    const after = last;
    last = all.findIndex((t, i) => i > after && t.ts - all[i - 1]!.ts > 500);
  }
  push(feed, at(8.2), last);
  await idle(feed);
  push(
    feed,
    all.findIndex((t) => t.ts > all[last - 1]!.ts + 900_000),
    at(8.4),
  );
  await idle(feed);
  const knownTs = all[last - 1]!.ts + 50;
  const { ret10, ret60, ret300, revertedTs } = reference.get(knownTs)!;
  expect(ret60).not.toBeNull();
  const row = storage.series.since(0, knownTs).find((series) => series.knownTs === knownTs);
  expect(row).toMatchObject({ ret10, ret60, ret300, revertedTs });
});

it('tries again at once after an interruption', async () => {
  let asked = 0;
  const feed = start(openMemory(), () => {
    asked++;
    throw new Error('no connection');
  });
  push(feed, at(9), at(9.01));
  await idle(feed);
  expect(asked).toBe(1);
  push(feed, at(9.02), at(9.03));
  await idle(feed);
  expect(asked).toBeGreaterThan(1);
});

it('settles history again when that failed once', async () => {
  const storage = openMemory();
  const feed = start(storage);
  vi.spyOn(storage.series, 'firstUnsettledTs').mockImplementationOnce(() => {
    throw new Error('database is locked');
  });
  push(feed, at(9), at(9.1));
  await idle(feed);
  expect(feed.status().error).toContain('database is locked');
  passHours(0.1);
  await idle(feed);
  expect(feed.status().error).toBeNull();
});

it('does not give up a hole before 24 h after it are stored, but settles what it can', async () => {
  const storage = openMemory();
  const [a, b, c, end] = [8.2, 8.5, 8.51, 8.9].map(at) as [number, number, number, number];
  const feed = start(storage, (instrument, hole) => {
    if (!hole.after) throw new Error('no archive');
    return exchange.loadHole(instrument, hole);
  });
  push(feed, a, b);
  push(feed, c, end);
  await idle(feed);
  expect(storage.segments.list(0)).toHaveLength(1);
  const loaded = storage.series.since(0, all[b]!.ts).filter((row) => row.knownTs < all[c]!.ts);
  expect(loaded.length).toBeGreaterThan(100);
  expect(loaded.filter((row) => row.ret300 === null).length).toBeLessThan(5);
  await keepTrying(feed);
  expect(storage.ranks.lastRankedTs(0)).toBeNull();
});
