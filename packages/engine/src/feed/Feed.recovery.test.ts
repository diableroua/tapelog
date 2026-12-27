import { DAY, HOUR, MINUTE } from '@tapelog/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanBefore } from '../storage/index.ts';
import { clock, freezeClock, idle } from '../testing/clock.ts';
import {
  LIVE,
  NOW,
  afterBreak,
  all,
  at,
  countTrades,
  exchange,
  expectAlmostAll,
  keepTrying,
  onePass,
  passHours,
  push,
  recorded,
  resume,
  start,
  waitAttempts,
  withShortHoles,
} from '../testing/failingFeed.ts';
import { openMemory } from '../testing/openMemory.ts';
import { afterShortPause } from '../testing/trades.ts';
import type { Feed } from './Feed.ts';

/** Rare coincidences of errors, interruptions and steps of loading and ranking. */
vi.setConfig({ testTimeout: 60_000 });

beforeEach(() => {
  freezeClock(NOW);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

it('loses nothing when saving fails between two steps of ranking', async () => {
  const storage = openMemory();
  const feed = start(storage);
  // A new ticker with over 10 000 series without ranks: ranking them takes two steps.
  const [b, end] = [0.7, 0.71].map(at) as [number, number];
  const { ranks } = storage;
  const next = ranks.next.bind(ranks);
  let hasFailed = false;
  vi.spyOn(ranks, 'next').mockImplementation((...args) => {
    if (!hasFailed) {
      hasFailed = true;
      // Runs right after this step.
      queueMicrotask(() => {
        expect(ranks.firstUnrankedTs(0)).not.toBeNull();
        resume(feed, b, b + 200);
        vi.spyOn(storage, 'save').mockImplementationOnce(() => {
          throw new Error('database is locked');
        });
        feed.flush();
        expect(feed.status().error).toContain('database is locked');
      });
    }
    return next(...args);
  });
  push(feed, 0, b);
  await idle(feed);
  expect(hasFailed).toBe(true);
  resume(feed, b + 200, end);
  await idle(feed);
  expect(storage.segments.list(0)).toHaveLength(1);
  expect(countTrades(storage)).toBe(end); // every trade before end
});

it('sees an interruption that happens just when loading ends', async () => {
  const storage = recorded();
  const [b, c, end] = [1.15, 1.16, 1.18].map(at) as [number, number, number];
  let isFirst = true;
  const feed: Feed = start(storage, async function* (instrument, hole) {
    yield* exchange.loadHole(instrument, hole);
    if (isFirst) feed.push(all[c]!, false);
    isFirst = false;
  });
  push(feed, afterShortPause(all, LIVE), b);
  await idle(feed);
  resume(feed, c + 1, end);
  await idle(feed);
  expect(storage.segments.list(0)).toHaveLength(1);
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
  expectAlmostAll(storage, LIVE, end);
});

it('does not pass a hole after one error, and settles series meanwhile', async () => {
  const storage = recorded();
  const end = at(1.15);
  const c = afterBreak(LIVE, 40 * MINUTE);
  let asked = 0;
  const feed = start(storage, (instrument, hole) => {
    if (++asked === 1) throw new Error('503');
    return exchange.loadHole(instrument, hole);
  });
  // Settling the stored series is work too: idle() and the interface must see it.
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
  expect(storage.segments.list(0)).toHaveLength(2);
  expect(storage.ranks.lastRankedTs(0)).toBeLessThan(all[LIVE]!.ts);
  passHours(0.1);
  await idle(feed);
  const before = { fromTs: 0, toTs: all[0]!.ts }; // before the first trade
  expect(feed.status()).toMatchObject({ error: null, gaps: [before] });
  expect(storage.segments.list(0)).toMatchObject([{ fromTs: all[0]!.ts }]);
  expect(countTrades(storage)).toBe(end);
  expectAlmostAll(storage, LIVE, end);
});

it('does not pass a hole without a connection', async () => {
  const storage = recorded();
  const c = afterBreak(LIVE, 40 * MINUTE);
  const feed = start(storage, () => {
    throw new Error('offline');
  });
  const isPassed = () => storage.ranks.lastRankedTs(0)! > all[c]!.ts;
  push(feed, c, at(1.1));
  await idle(feed);
  feed.isConnected = false;
  await keepTrying(feed);
  expect(feed.status().error).toContain('offline');
  expect(isPassed()).toBe(false);
  feed.isConnected = true;
  await idle(feed);
  expect(isPassed()).toBe(false); // the failures without a connection were not counted
  await keepTrying(feed);
  expect(feed.status().error).toBeNull();
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
  expect(isPassed()).toBe(true);
});

it('does not pass a hole while disconnected, even after 3 counted failures', async () => {
  const storage = recorded();
  const c = afterBreak(LIVE, 40 * MINUTE);
  const { feed, asked } = withShortHoles(storage, c);
  push(feed, c, at(1.08));
  await waitAttempts(storage, feed, asked, 2);
  vi.spyOn(storage.ranks, 'next').mockImplementationOnce(() => {
    throw new Error('database is locked');
  });
  await waitAttempts(storage, feed, asked, 3); // ranking begins and fails
  expect(storage.ranks.firstUnrankedTs(0)).not.toBeNull();
  feed.isConnected = false;
  await keepTrying(feed);
  expect(storage.ranks.firstUnrankedTs(0)).not.toBeNull();
  feed.isConnected = true;
  passHours(0.6);
  await idle(feed);
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
});

it('ranks a loaded hole that follows a very short recording', async () => {
  const storage = recorded();
  const one = afterBreak(LIVE, 40 * MINUTE);
  const c = afterBreak(one + 1, 40 * MINUTE);
  const end = at(1.2);
  let asked = 0;
  const feed = start(storage, (instrument, hole) => {
    if (++asked <= 2) throw new Error('503');
    return exchange.loadHole(instrument, hole);
  });
  push(feed, one, one + 1);
  push(feed, c, end);
  await idle(feed);
  expect(storage.segments.list(0)).toHaveLength(3);
  passHours(0.1);
  await idle(feed);
  expect(storage.segments.list(0)).toHaveLength(1);
  expectAlmostAll(storage, one, end);
});

it('ranks series before a permanent hole against their own 24 h', async () => {
  const storage = recorded();
  const [b, c, end] = [1.15, 1.2, 2.21].map(at) as [number, number, number]; // a hole of 1.2 h
  const feed = start(storage);
  resume(feed, LIVE, b);
  push(feed, c, end);
  passHours(24);
  await idle(feed);
  expect(storage.segments.list(0)).toHaveLength(2);
  expectAlmostAll(storage, LIVE, b);
  const warm = storage.series.since(0, all[c]!.ts).filter((row) => row.knownTs < all[c]!.ts + DAY);
  expect(warm.length).toBeGreaterThan(100);
  expect(warm.every((row) => row.sizeRank === null)).toBe(true);
  const later = storage.series.since(0, all[c]!.ts + DAY + 10_000);
  expect(later.length).toBeGreaterThan(5);
  expect(later.every((row) => row.sizeRank !== null)).toBe(true);
});

it('settles the last series before a long interruption', async () => {
  const storage = recorded();
  const feed = start(storage);
  // The ranker would drop a small series, and the last one is what matters here.
  let last = at(1.06);
  const reference = new Map(
    onePass()
      .series.since(0, 0)
      .map((row) => [row.knownTs, row]),
  );
  while (!reference.has(all[last - 1]!.ts + 50)) {
    const after = last;
    last = all.findIndex((t, i) => i > after && t.ts - all[i - 1]!.ts > 500);
  }
  resume(feed, LIVE, last);
  await idle(feed);
  push(
    feed,
    all.findIndex((t) => t.ts > all[last - 1]!.ts + 900_000),
    at(1.09),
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
  const feed = start(recorded(), () => {
    asked++;
    throw new Error('no connection');
  });
  push(feed, at(1.06), at(1.07));
  await idle(feed);
  expect(asked).toBe(1);
  push(feed, at(1.08), at(1.09));
  await idle(feed);
  expect(asked).toBeGreaterThan(1);
});

it('settles series again when that failed once', async () => {
  const storage = openMemory();
  const feed = start(storage);
  vi.spyOn(storage.series, 'firstUnsettledTs').mockImplementationOnce(() => {
    throw new Error('database is locked');
  });
  push(feed, 0, at(0.02));
  await idle(feed);
  expect(feed.status().error).toContain('database is locked');
  passHours(0.1);
  await idle(feed);
  expect(feed.status().error).toBeNull();
});

it('settles a filled hole while ranking still waits for another', async () => {
  const storage = recorded();
  const b = afterBreak(LIVE, 40 * MINUTE);
  const d = b + 200;
  const e = afterBreak(d, 20 * MINUTE);
  const { feed, asked } = withShortHoles(storage, b);
  push(feed, b, d);
  push(feed, e, at(1.12));
  await idle(feed);
  expect(asked()).toEqual([0]);
  expect(storage.segments.list(0)).toHaveLength(2);
  const loaded = storage.series.since(0, all[d]!.ts).filter((row) => row.knownTs < all[e]!.ts);
  expect(loaded.length).toBeGreaterThan(100);
  expect(loaded.filter((row) => row.ret300 === null).length).toBeLessThan(5);
  expect(storage.ranks.lastRankedTs(0)).toBeLessThan(all[LIVE]!.ts);
});

/** When the cleaning runs, and what the exchange does after it. */
describe.each([
  { given: 0, then: 'gives the rest', fails: false },
  { given: 1, then: 'gives the rest', fails: false },
  { given: 1, then: 'fails', fails: true },
  { given: 3, then: 'ends', fails: false },
])(
  'a cleaning after $given of 3 batches deletes the trades before a hole',
  ({ given, then, fails }) => {
    it(`writes nothing more of the hole when the exchange ${then}, and recording goes on`, async () => {
      // The computer slept for 8 days in the middle of a load.
      freezeClock(HOUR);
      const storage = openMemory();
      const [b, c, d] = [100, 130, 200];
      const feed: Feed = start(storage, async function* () {
        for (let i = 0; i <= 3; i++) {
          if (i === given) {
            clock.passedMs += 8 * DAY;
            const cleaning = cleanBefore(storage, 0, Date.now() - 7 * DAY - HOUR, () =>
              feed.noteCut(),
            );
            while (!cleaning.next().done);
            expect(storage.segments.list(0)).toHaveLength(1);
            if (fails) throw new Error('connection reset');
          }
          if (i < 3) yield all.slice(b + i * 10, b + (i + 1) * 10);
        }
      });
      push(feed, 0, b);
      push(feed, c, d);
      await idle(feed);
      const [left, ...others] = storage.segments.list(0);
      expect(others).toEqual([]);
      expect(left).toMatchObject({ firstId: all[c]!.id, lastId: all[d - 1]!.id });
      expect(left!.fromTs).toBe(all[d - 1]!.ts);
      expect(countTrades(storage)).toBe(0);
      expect(feed.status().error).toBeNull();
      expect(console.error).not.toHaveBeenCalled();

      const later = all
        .slice(d, d + 100)
        .map((trade) => ({ ...trade, ts: trade.ts + HOUR + 8 * DAY }));
      for (const trade of later) feed.push(trade, true);
      await idle(feed);
      expect(storage.segments.list(0)).toMatchObject([{ id: left!.id, lastId: later.at(-1)!.id }]);
      expect(
        storage.bars.volumes(0, 0, 20 * DAY, 1).reduce((sum, row) => sum + row.trades, 0),
      ).toBe(100);
      expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
      expect(feed.status().error).toBeNull();
    });
  },
);
