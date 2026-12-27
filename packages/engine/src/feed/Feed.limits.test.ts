import { MINUTE } from '@tapelog/core';
import { HistoryLimit, type Hole } from '@tapelog/exchanges';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { freezeClock, idle } from '../testing/clock.ts';
import {
  LIVE,
  NOW,
  afterBreak,
  all,
  at,
  countTrades,
  exchange,
  isRanked,
  keepTrying,
  push,
  recorded,
  resume,
  start,
} from '../testing/failingFeed.ts';
import { afterShortPause } from '../testing/trades.ts';

/** Holes whose trades the exchange does not offer by its own rules. */
vi.setConfig({ testTimeout: 60_000 });

beforeEach(() => {
  freezeClock(NOW);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

/** A feed that meets a limit at the holes before the given trades and gets the others. */
function withLimits(...before: number[]) {
  const storage = recorded();
  const asked: Hole[] = [];
  const feed = start(storage, async function* (instrument, hole) {
    asked.push(hole);
    if (before.some((i) => all[i]!.id === hole.before.id))
      throw new HistoryLimit('Trades only since 12:00', { limit: 'only the latest trades' });
    yield* exchange.loadHole(instrument, hole);
  });
  return { storage, feed, asked: () => asked.map((hole) => Number(hole.before.id) - 1000) };
}
const lineOf = (minutes: number) => [
  'Binance usdm BTCUSDT',
  `A gap of ${minutes} min stays: only the latest trades`,
];

it('a hole that meets a limit of the exchange is permanent at once', async () => {
  const c = afterBreak(LIVE, 40 * MINUTE);
  const [d, end] = [1.1, 1.11].map(at) as [number, number];
  const { storage, feed, asked } = withLimits(c);
  push(feed, c, d);
  await idle(feed); // the clock stands still: no attempt after the first is due
  expect(asked()).toEqual([c]);
  expect(feed.status().error).toBeNull();
  expect(feed.status().gaps).toEqual([
    { fromTs: 0, toTs: all[0]!.ts },
    { fromTs: all[LIVE - 1]!.ts, toTs: all[c]!.ts },
  ]);
  // Ranking went on, with a new warm-up as the hole is longer than 5 min.
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
  expect(storage.ranks.lastRankedTs(0)).toBeGreaterThan(all[c]!.ts);

  await keepTrying(feed);
  resume(feed, d, end);
  await idle(feed);
  expect(asked()).toEqual([c]);
  expect(vi.mocked(console.error).mock.calls).toEqual([lineOf(40)]);
  const after = storage.series.since(0, all[c]!.ts);
  expect(after.length).toBeGreaterThan(20);
  expect(after.every((row) => row.sizeRank === null)).toBe(true);
});

it('ranks across a short hole that meets a limit without a new warm-up', async () => {
  const c = afterShortPause(all, LIVE);
  const { storage, feed, asked } = withLimits(c);
  push(feed, c, at(1.08));
  await idle(feed);
  expect(asked()).toEqual([c]);
  expect(isRanked(storage, all[c]!.ts, all[at(1.08)]!.ts)).toBe(true);
});

it('another hole after it is still tried', async () => {
  const c = afterBreak(LIVE, 40 * MINUTE);
  const d = c + 200;
  const e = afterBreak(d, 10 * MINUTE);
  const f = e + 200;
  const g = afterBreak(f, 10 * MINUTE);
  const { storage, feed, asked } = withLimits(c, g);
  push(feed, c, d);
  push(feed, e, f); // both are known at the first attempt
  await idle(feed);
  expect(asked()).toEqual([c, e]);
  expect(storage.segments.list(0)).toHaveLength(2);
  expect(countTrades(storage)).toBe(LIVE + f - c);
  push(feed, g, g + 200);
  await idle(feed);
  expect(asked()).toEqual([c, e, g]);
  expect(storage.segments.list(0)).toHaveLength(3);
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
  // Each gap that stays has its own line.
  expect(vi.mocked(console.error).mock.calls).toEqual([lineOf(40), lineOf(10)]);
});
