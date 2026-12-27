import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Storage } from '../storage/index.ts';
import { freezeClock, idle } from '../testing/clock.ts';
import {
  LIVE,
  NOW,
  all,
  at,
  countTrades,
  isRanked,
  keepTrying,
  onePass,
  passHours,
  push,
  recorded,
  resume,
  waitAttempts,
  withShortHoles,
} from '../testing/failingFeed.ts';
import { afterShortPause } from '../testing/trades.ts';

/** A short hole after ranking went across it: filled late, or given up. */
vi.setConfig({ testTimeout: 60_000 });

beforeEach(() => {
  freezeClock(NOW);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

/** Ranks of the series known from trade `from` on. */
const ranksAfter = (storage: Storage, from: number) =>
  storage.series
    .since(0, all[from]!.ts)
    .map((row) => [row.knownTs, row.side, row.sizeRank, row.efficiency, row.label].join());

for (const isPartial of [false, true]) {
  it(`ranks after a short hole ${isPartial ? 'partly ' : ''}filled late as it would after a restart`, async () => {
    const [mid, end] = [1.08, 1.16].map(at) as [number, number];
    const c = afterShortPause(all, LIVE);
    /** Ranks across the hole, then fills it. */
    async function fillLate(storage: Storage) {
      const { feed, state, asked } = withShortHoles(storage, c);
      push(feed, c, mid);
      await waitAttempts(storage, feed, asked, 3);
      state.canFill = !isPartial;
      state.isPartial = isPartial;
      passHours(1);
      await idle(feed);
      state.isPartial = false;
      expect(storage.segments.list(0)).toHaveLength(isPartial ? 2 : 1);
      expect(countTrades(storage)).toBe(isPartial ? mid - (c - LIVE - 10) : mid);
      return feed;
    }

    const continued = recorded();
    const feed = await fillLate(continued);
    resume(feed, mid, end);
    await idle(feed);
    const expected = ranksAfter(continued, mid);
    continued.close();

    const restarted = recorded();
    (await fillLate(restarted)).close();
    const after = withShortHoles(restarted, c).feed; // the rest of the hole still gives nothing
    resume(after, mid, end);
    await idle(after);
    expect(expected.length).toBeGreaterThan(100);
    expect(ranksAfter(restarted, mid)).toEqual(expected);
  });
}

it('ranks the series of a short hole filled late, after hours of live ranking, against the 24 h before them', async () => {
  // Spec, Short holes: filled late, its own series are ranked against the 24 h before them. Guide (service): the
  // rank entries before a late hole are kept for that (RANK_KEEP_MS). One pass has every trade and prunes nothing,
  // so its ranks of these series are the ones the rule asks for.
  const storage = recorded();
  const mid = at(1.25);
  const c = afterShortPause(all, LIVE);
  const { feed, state, asked } = withShortHoles(storage, c);
  push(feed, c, mid); // 4.8 h of trades after the hole, ranked live once ranking goes across it
  await waitAttempts(storage, feed, asked, 3);
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
  state.canFill = true;
  passHours(1);
  await idle(feed);
  expect(storage.segments.list(0)).toHaveLength(1);

  const ofHole = (source: Storage) =>
    source.series.since(0, all[LIVE]!.ts).filter((row) => row.knownTs < all[c]!.ts);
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

it('gives up trying a short hole 24 h after its end by the clock', async () => {
  const storage = recorded();
  const [mid, end] = [1.08, 1.1].map(at) as [number, number];
  const c = afterShortPause(all, LIVE);
  const { feed, asked } = withShortHoles(storage, c);
  push(feed, c, mid);
  await keepTrying(feed);
  expect(asked().length).toBeGreaterThan(3);
  resume(feed, mid, end);
  passHours(24);
  await idle(feed);
  const tried = asked().length;
  await keepTrying(feed);
  expect(asked()).toHaveLength(tried);
  expect(feed.status().error).toBeNull();
  expect(storage.segments.list(0)).toHaveLength(2);
  expect(isRanked(storage, all[c]!.ts, all[end - 1]!.ts)).toBe(true);
});
