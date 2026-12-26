import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Storage } from '../storage/index.ts';
import { freezeClock, idle } from '../testing/clock.ts';
import {
  all,
  at,
  buildOnePass,
  countTrades,
  isRanked,
  keepTrying,
  onePass,
  passHours,
  push,
  waitAttempts,
  withShortHoles,
} from '../testing/failingFeed.ts';
import { openMemory } from '../testing/openMemory.ts';
import { afterShortPause } from '../testing/trades.ts';

/** A short hole after ranking went across it: filled late, or given up. */
vi.setConfig({ testTimeout: 60_000 });

beforeEach(() => {
  freezeClock();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

beforeAll(buildOnePass, 60_000);

/** Ranks of the series known from trade `from` on. */
const ranksAfter = (storage: Storage, from: number) =>
  storage.series
    .since(0, all[from]!.ts)
    .map((row) => [row.knownTs, row.side, row.sizeRank, row.efficiency, row.label].join());

for (const isPartial of [false, true]) {
  it(`ranks after a short hole ${isPartial ? 'partly ' : ''}filled late as it would after a restart`, async () => {
    const [a, b, mid, end] = [8.2, 8.5, 8.6, 8.8].map(at) as [number, number, number, number];
    const c = afterShortPause(all, b);
    /** Ranks across the hole, then fills it. */
    async function fillLate(storage: Storage) {
      const { feed, state, asked } = withShortHoles(storage, c);
      push(feed, a, b);
      push(feed, c, mid);
      await waitAttempts(storage, feed, asked, 3);
      state.canFill = !isPartial;
      state.isPartial = isPartial;
      passHours(1);
      await idle(feed);
      state.isPartial = false;
      expect(storage.segments.list(0)).toHaveLength(isPartial ? 2 : 1);
      expect(countTrades(storage)).toBe(isPartial ? mid - (c - b - 10) : mid);
      return feed;
    }

    const continued = openMemory();
    const feed = await fillLate(continued);
    for (let i = mid; i < end; i++) feed.push(all[i]!, true);
    await idle(feed);
    const expected = ranksAfter(continued, mid);
    continued.close();

    const restarted = openMemory();
    (await fillLate(restarted)).close();
    const after = withShortHoles(restarted, c).feed; // the rest of the hole still gives nothing
    for (let i = mid; i < end; i++) after.push(all[i]!, true);
    await idle(after);
    expect(expected.length).toBeGreaterThan(100);
    expect(ranksAfter(restarted, mid)).toEqual(expected);
  });
}

it('ranks the series of a short hole filled late, after hours of live ranking, against the 24 h before them', async () => {
  // Spec, Short holes: filled late, its own series are ranked against the 24 h before them. Guide (service): the
  // rank entries before a late hole are kept for that (RANK_KEEP_MS). One pass has every trade and prunes nothing,
  // so its ranks of these series are the ones the rule asks for.
  const storage = openMemory();
  const [a, b, mid] = [8.2, 8.5, 8.6].map(at) as [number, number, number];
  const c = afterShortPause(all, b);
  const { feed, state, asked } = withShortHoles(storage, c);
  push(feed, a, b);
  push(feed, c, mid); // 2.4 h of trades after the hole, ranked live once ranking goes across it
  await waitAttempts(storage, feed, asked, 3);
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
  state.canFill = true;
  passHours(1);
  await idle(feed);
  expect(storage.segments.list(0)).toHaveLength(1);

  const ofHole = (source: Storage) =>
    source.series.since(0, all[b]!.ts).filter((row) => row.knownTs < all[c]!.ts);
  // The series cut at the join of history and live trades at `a` is one of thousands in the window: it moves a
  // percentile by less than 0.001.
  const expected = ofHole(onePass()).map(({ knownTs, side, sizeRank, efficiency, label }) => ({
    knownTs,
    side,
    sizeRank: expect.closeTo(sizeRank!, 2),
    efficiency: expect.closeTo(efficiency!, 2),
    label,
  }));
  expect(expected.length).toBeGreaterThan(2);
  expect(ofHole(storage)).toMatchObject(expected);
  expect(ofHole(storage)).toHaveLength(expected.length);
});

it('gives up trying a short hole when 24 h after it are stored', async () => {
  const storage = openMemory();
  const [a, b, mid, end] = [8.2, 8.5, 8.6, 9.6].map(at) as [number, number, number, number];
  const c = afterShortPause(all, b);
  const { feed, asked } = withShortHoles(storage, c);
  push(feed, a, b);
  push(feed, c, mid);
  await keepTrying(feed);
  expect(asked().length).toBeGreaterThan(3);
  for (let i = mid; i < end; i++) feed.push(all[i]!, true);
  passHours(1);
  await idle(feed);
  const tried = asked().length;
  await keepTrying(feed);
  expect(asked()).toHaveLength(tried);
  expect(feed.status().error).toBeNull();
  expect(storage.segments.list(0)).toHaveLength(2);
  expect(isRanked(storage, all[c]!.ts, all[end - 1]!.ts)).toBe(true);
});
