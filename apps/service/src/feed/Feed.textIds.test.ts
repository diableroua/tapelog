import { DAY, MINUTE, SECOND, type Trade } from '@tapelog/core';
import type { Exchange, Hole } from '@tapelog/exchanges';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HoleCursor, recentTrades } from '../../../../packages/exchanges/src/HoleCursor.ts';
import { RecentIds } from '../../../../packages/exchanges/src/RecentIds.ts';
import type { RankEntry, Storage } from '../storage/index.ts';
import { clock, freezeClock, idle } from '../testing/clock.ts';
import { dumpStored, settledSeries } from '../testing/compare.ts';
import { market } from '../testing/market.ts';
import { openMemory } from '../testing/openMemory.ts';
import { storeAll } from '../testing/storeAll.ts';
import { makeTrades } from '../testing/trades.ts';
import { Feed } from './Feed.ts';

/**
 * Exchanges whose trade ids are text and not ordered, like Bybit and Hyperliquid: gaps are known only from
 * reconnections, a new connection may start with a list of the latest trades, and holes are filled through
 * HoleCursor from day archives and a list of the latest trades.
 */

/** Loading days of history takes a few seconds. */
vi.setConfig({ testTimeout: 60_000 });

// Multiplying by an odd number is a bijection modulo 2^32, so the ids stay unique.
const all: Trade[] = makeTrades(8.4).map((trade, i) => ({
  ...trade,
  id: ((i * 2654435761) % 2 ** 32).toString(36),
}));
/** Index of the first trade of a burst after ts, so that no series is cut. */
const at = (ts: number) => all.findIndex((t, i) => t.ts > ts && t.ts - all[i - 1]!.ts > 500);

interface Venue {
  hasArchives: boolean;
  /** The latest trades from REST when `end` trades have happened. */
  latest: (end: number) => Trade[];
  /** The trades a new connection starts with. */
  snapshot: (end: number) => Trade[];
}
/** REST gives about 75 s of trades of a quiet ticker, and is what the connector starts every connection with. */
const bybitLike: Venue = {
  hasArchives: true,
  latest: (end) => all.slice(0, end).filter((t) => t.ts > all[end - 1]!.ts - 75 * SECOND),
  snapshot: (end) => bybitLike.latest(end),
};
/** REST gives 10 trades, a subscription starts with 30, and there are no archives. */
const hyperliquidLike: Venue = {
  hasArchives: false,
  latest: (end) => all.slice(end - 10, end),
  snapshot: (end) => all.slice(end - 30, end),
};

/** The exchange, the trades that have happened on it so far and the holes it was asked for. */
function setup(venue: Venue) {
  const state = {
    end: 0,
    holes: [] as { hole: Hole; error?: unknown }[],
    /** Fails the attempt at this hole when it gives true. */
    fails: (_: Hole) => false,
  };
  const sourceAt = (ts: number) => {
    const day = Math.floor(ts / DAY);
    const isArchived = venue.hasArchives && day < Math.floor(all[state.end - 1]!.ts / DAY);
    const trades = all.filter((t) => Math.floor(t.ts / DAY) === day);
    return isArchived
      ? { trades, fromTs: day * DAY, toTs: (day + 1) * DAY }
      : recentTrades(venue.latest(state.end));
  };
  const exchange: Exchange = {
    name: 'Test',
    type: 'usdm',
    listTickers: async () => [],
    openStream: () => () => {},
    async *loadHole(_, hole) {
      const asked: (typeof state.holes)[number] = { hole };
      state.holes.push(asked);
      try {
        if (state.fails(hole)) throw new Error('The exchange is busy');
        const cursor = new HoleCursor(hole, 'Test');
        while (!cursor.isDone) yield* cursor.take(sourceAt(cursor.position.ts));
      } catch (error) {
        asked.error = error;
        throw error;
      }
    },
  };
  const storage = openMemory();
  /** Trades passed as not next: where stored segments start. */
  const starts: Trade[] = [];
  /** A new Feed and stream after the last stored trade, as Recorder starts them. */
  const start = () => {
    const feed = new Feed({ storage, market, exchange });
    feed.isConnected = true;
    const last = storage.segments.list(0).at(-1);
    const recent = new RecentIds(
      {
        onTrade: (trade, isNext) => {
          if (!isNext) starts.push(trade);
          feed.push(trade, isNext);
        },
        onMissed: (after, before) => feed.cut(after, before),
      },
      last && { id: last.lastId, ts: last.toTs },
    );
    return { feed, recent };
  };
  /** A connection from trade `from` to `to`, starting with what the venue sends then. */
  const connect = ({ feed, recent }: ReturnType<typeof start>, from: number, to: number) => {
    state.end = from;
    recent.snapshot(venue.snapshot(from));
    for (let i = from; i < to; i++) {
      state.end = i + 1;
      recent.push(all[i]!);
      if (i % 50 === 0) feed.flush();
    }
    feed.flush();
  };
  return { state, storage, starts, start, connect };
}

/** Flushes like the service does until nothing is loading, then checks that history is complete and ranked. */
async function ready(storage: Storage, feed: Feed) {
  await idle(feed);
  expect(storage.segments.list(0)).toMatchObject([{ fromTs: 0 }]);
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
}

/** Trades up to `end` stored in one pass, built once for each end: the tests only read them. */
const passes = new Map<number, Storage>();
function onePassTo(end: number) {
  if (!passes.has(end)) passes.set(end, storeAll(all.slice(0, end)));
  return passes.get(end)!;
}

beforeEach(() => {
  freezeClock();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

it('gives the same data as one pass when lists of the latest trades cover every reconnection', async () => {
  const { state, storage, starts, start, connect } = setup(bybitLike);
  // History before a comes from day archives and, after midnight, from the latest trades, which still reach it.
  const [a, b, c] = [8 * DAY + 5 * SECOND, 8 * DAY + 45 * SECOND, 8.1 * DAY].map(at) as [
    number,
    number,
    number,
  ];
  const d = at(all[c]!.ts + 30 * SECOND);
  const [e, f] = [at(8.2 * DAY), at(8.2 * DAY + 20 * SECOND)];
  let recording = start();
  connect(recording, a, b);
  await ready(storage, recording.feed);
  const asked = state.holes.length;
  // A reconnection without loss, and one that lost trades from c to d that the list brings back.
  connect(recording, b, c);
  connect(recording, d, e);
  expect(state.holes).toHaveLength(asked);
  expect(storage.segments.list(0)).toHaveLength(1);
  // A restart: the list repeats stored trades and brings the ones missed meanwhile.
  recording.feed.close();
  recording = start();
  connect(recording, f, all.length);
  await ready(storage, recording.feed);
  expect(state.holes).toHaveLength(asked);

  const end = all.at(-1)!.ts;
  expect(starts).toEqual([bybitLike.snapshot(a)[0]]);
  const onePass = onePassTo(all.length);
  expect(dumpStored(storage, end)).toEqual(dumpStored(onePass, end));
  // The restart continues the stored segment, so series around it are as in one pass. Only the live start is a join.
  const [actual, reference] = [storage, onePass].map((source) =>
    settledSeries(source, starts, end),
  );
  expect(reference!.length).toBeGreaterThan(500);
  expect(actual).toEqual(reference);
});

it('fills a trade that the stream never brought late, after the series behind it are ranked, once', async () => {
  const { state, storage, starts, start, connect } = setup(bybitLike);
  const [a, b, missed] = [8 * DAY + 5 * SECOND, 8 * DAY + 45 * SECOND, 8.05 * DAY].map(at) as [
    number,
    number,
    number,
  ];
  const [c, filled, end] = [missed + 5, missed + 15, missed + 18];
  const recording = start();
  connect(recording, a, b);
  await ready(storage, recording.feed);
  // The connection loses the first trade of a burst, and the latest trades the next one starts with have it.
  connect(recording, b, missed);
  for (let i = missed + 1; i < c; i++) recording.recent.push(all[i]!);
  connect(recording, c, filled);
  expect(storage.segments.list(0)).toHaveLength(2);
  await ready(storage, recording.feed);
  // The next connection starts with a list that still has the trade: it is not loaded again.
  const asked = state.holes.length;
  connect(recording, filled, end);
  expect(storage.segments.list(0)).toHaveLength(1);
  await ready(storage, recording.feed);
  expect(state.holes).toHaveLength(asked);

  const endTs = all[end - 1]!.ts;
  const onePass = onePassTo(end);
  expect(dumpStored(storage, endTs)).toEqual(dumpStored(onePass, endTs));
  const joins = [starts[0]!, all[missed]!];
  const [actual, reference] = [storage, onePass].map((source) =>
    settledSeries(source, joins, endTs),
  );
  expect(reference!.length).toBeGreaterThan(100);
  expect(actual).toEqual(reference);
  recording.feed.close();
});

it('loads a run once when a later list shows more of its hole', async () => {
  let list: Trade[] | undefined;
  const { state, storage, start, connect } = setup({
    ...bybitLike,
    snapshot: (n) => list ?? bybitLike.latest(n),
  });
  const [a, b] = [8 * DAY + 5 * SECOND, 8 * DAY + 45 * SECOND].map(at) as [number, number];
  const isAlone = (i: number) => all[i - 1]!.ts < all[i]!.ts && all[i]!.ts < all[i + 1]!.ts;
  // Missed: m1 and m2 before b2, and x before c2, all in milliseconds of their own.
  const from = at(8.05 * DAY);
  const m1 = all.findIndex((_, i) => i > from && isAlone(i) && isAlone(i + 1));
  const x = all.findIndex((_, i) => i > m1 + 3 && isAlone(i));
  const [e1, e2, end] = [x + 5, x + 8, x + 11];
  const recording = start();
  connect(recording, a, b);
  await ready(storage, recording.feed);
  connect(recording, b, m1);
  for (let i = m1 + 2; i < e1; i++) if (i !== x) recording.recent.push(all[i]!);
  // The next connection starts with a list that has m2 and x, but not m1.
  list = all.slice(m1 + 1, e1);
  connect(recording, e1, e2);
  expect(storage.segments.list(0)).toHaveLength(3);
  await ready(storage, recording.feed);
  // The next one starts with a list that has m1 too, which the hole brought.
  const asked = state.holes.length;
  list = all.slice(m1 - 1, e2);
  connect(recording, e2, end);
  list = undefined;
  expect(storage.segments.list(0)).toHaveLength(1);
  await ready(storage, recording.feed);
  expect(state.holes).toHaveLength(asked);

  const endTs = all[end - 1]!.ts;
  const onePass = onePassTo(end);
  expect(dumpStored(storage, endTs)).toEqual(dumpStored(onePass, endTs));
  recording.feed.close();
});

describe('a cut that is not a short hole together with an earlier one', () => {
  const a = at(8 * DAY + 5 * SECOND);
  // A pause of just under 5 min after b - 1, so that any cut after it makes the holes too long together.
  const ends = Array.from({ length: 40 }, (_, i) => at(8 * DAY + 45 * SECOND) + i);
  const b = ends.find((end) => {
    const pauseTs = all[end - 1]!.ts + 299_000;
    return all.find((t) => t.ts > pauseTs)!.ts <= pauseTs + 1000;
  })!;
  const c = all.findIndex((t) => t.ts > all[b - 1]!.ts + 299_000);
  const missed = all.findIndex((t, i) => i > c + 100 && t.ts - all[i - 1]!.ts > 1000);
  const [cut, end] = [missed + 30, missed + 600];
  /** Live trades between the cut and the fill: about 2 min. */
  const filled = missed + 90;
  /** The latest trades reach back to the cut, but not to the pause. */
  const venue: Venue = {
    ...bybitLike,
    latest: (n) =>
      all.slice(0, n).filter((t) => t.ts > Math.min(all[n - 1]!.ts - 75 * SECOND, all[c + 50]!.ts)),
  };

  /** As a feed that was restarted before c and at the cut would store it: built once, the tests only read it. */
  let asRestarted: Storage | undefined;

  /** Trades lost by a reconnection after the cut. */
  const [lostFrom, lostTo] = [filled, filled + 60];

  /**
   * Records to the fill of the cut, whose first attempts fail. `hasGap`: a reconnection after the cut loses trades
   * that the latest trades still have. `offline`: turns during which the connection is down.
   */
  async function cutAndFill(failures: number, { hasGap = false, offline = 0 } = {}) {
    const { state, storage, starts, start, connect } = setup(venue);
    const recording = start();
    const { feed, recent } = recording;
    connect(recording, a, b);
    await ready(storage, feed);
    // A connection without a list of the latest trades: the short hole fails 3 times, then ranking goes across it.
    recent.reconnect();
    for (let i = c; i < missed; i++) recent.push(all[i]!);
    const ranked = (fromTs: number) =>
      storage.series.since(0, fromTs).filter((row) => row.sizeRank !== null);
    const turn = async () => {
      clock.passedMs += 31_000;
      await idle(feed);
    };
    for (let i = 0; i < 20 && !ranked(all[c]!.ts).length; i++) await turn();
    expect(ranked(all[c]!.ts).length).toBeGreaterThan(0);
    // The connection loses a trade, and the next one starts with a list that has it.
    const isCut = (hole: Hole) => hole.after?.id === all[missed - 1]!.id;
    let failed = 0;
    /** Rank entries of the series of the lost trades just before the cut is filled. */
    let lostEntries: RankEntry[] = [];
    state.fails = (hole) => {
      if (!isCut(hole)) return false;
      if (failed === failures)
        lostEntries = storage.ranks.range(0, all[lostFrom]!.ts, all[lostTo]!.ts);
      return failed++ < failures;
    };
    for (let i = missed + 1; i < cut; i++) recent.push(all[i]!);
    connect(recording, cut, filled);
    expect(storage.segments.list(0).slice(-2)).toMatchObject([
      { lastId: all[missed - 1]!.id },
      { firstId: all[missed + 1]!.id },
    ]);
    let next = filled;
    if (hasGap) {
      recent.reconnect();
      for (next = lostTo; next < lostTo + 10; next++) recent.push(all[next]!);
      state.end = next;
      feed.flush();
    }
    if (offline) {
      feed.isConnected = false;
      for (let i = 0; i < offline; i++) await turn();
      // Failures without a connection say nothing about the hole: series still wait for it.
      expect(storage.ranks.firstUnrankedTs(0)).not.toBeNull();
      feed.isConnected = true;
    }
    // It is late at once, as series after it are ranked, and still loaded.
    const isFilled = () =>
      storage.segments.list(0).length === 2 && storage.ranks.firstUnrankedTs(0) === null;
    for (let i = 0; i < 20 && !isFilled(); i++) await turn();
    expect(storage.segments.list(0)).toHaveLength(2);
    expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
    expect(state.holes.filter(({ hole }) => isCut(hole))).toHaveLength(failures + 1);
    for (let i = next; i < end; i++) {
      recent.push(all[i]!);
      if (i % 50 === 0) feed.flush();
    }
    await idle(feed);
    expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
    feed.close();

    // As a feed that was restarted before c and at the cut.
    const endTs = all[end - 1]!.ts;
    asRestarted ??= storeAll([...all.slice(0, b), ...all.slice(c, end)]);
    const expected = asRestarted;
    const stored = (source: Storage) => source.bars.range(0, all[c]!.ts, endTs + 1);
    expect(stored(storage)).toEqual(stored(expected));
    const joins = [
      starts[0]!,
      all[c]!,
      all[missed]!,
      all[cut]!,
      ...(hasGap ? [all[lostFrom]!, all[lostTo]!] : []),
    ];
    const series = (source: Storage) => settledSeries(source, joins, endTs);
    return { storage, restarted: expected, series, lostEntries };
  }

  it('holds ranking while its first attempts fail, so that series after it get labels', async () => {
    const { storage, restarted, series } = await cutAndFill(1);
    expect(series(restarted).length).toBeGreaterThan(100);
    expect(series(storage)).toEqual(series(restarted));
  });

  it('holds back the ranks of a later hole that is filled while it fails', async () => {
    const { storage, restarted, series, lostEntries } = await cutAndFill(2, { hasGap: true });
    // They were stored unranked, as series after the cut wait for it, and ranked only once it was filled.
    expect(lostEntries.length).toBeGreaterThan(0);
    expect(lostEntries.filter(({ sizeClass }) => sizeClass !== null)).toEqual([]);
    expect(series(storage)).toEqual(series(restarted));
  });

  it('holds ranking while its attempts fail without a connection, as they are not counted', async () => {
    const { storage, restarted, series } = await cutAndFill(6, { offline: 5 });
    expect(series(storage)).toEqual(series(restarted));
  });

  it('is filled after ranking went on across it: series meanwhile stay without ranks, later ones get them', async () => {
    const { storage, restarted, series } = await cutAndFill(3);
    const [meanwhileTs, laterTs] = [all[cut]!.ts + 2 * SECOND, all[filled]!.ts + 2 * SECOND];
    // Known before the fill: a series still open then is ranked when it ends.
    const meanwhile = storage.series
      .since(0, meanwhileTs)
      .filter((row) => row.knownTs < all[filled]!.ts);
    expect(meanwhile.length).toBeGreaterThan(0);
    expect(meanwhile.every((row) => row.sizeRank === null && row.label === null)).toBe(true);
    const isLater = (row: string) => JSON.parse(row).knownTs > laterTs;
    const later = series(restarted).filter(isLater);
    expect(later.length).toBeGreaterThan(10);
    expect(series(storage).filter(isLater)).toEqual(later);
  });
});

it('cuts nothing unless both trades lie inside the live segment', () => {
  const { storage, start, connect } = setup(bybitLike);
  const [a, b, c] = [8.1 * DAY, 8.11 * DAY, 8.12 * DAY].map(at) as [number, number, number];
  const recording = start();
  connect(recording, a, a + 20);
  // Too late for the latest trades to reach back: a new segment.
  connect(recording, b, c);
  const segments = storage.segments.list(0);
  expect(segments).toHaveLength(2);
  const { feed } = recording;
  feed.cut(all[a + 5]!, all[a + 7]!); // in an earlier segment
  feed.cut(all[c - 1]!, all[c - 1]!); // after the end
  feed.cut(all[b + 5]!, all[c + 10]!); // from inside to a trade after the end
  const first = all.findIndex((t) => t.id === segments[1]!.firstId);
  feed.cut(all[first - 1]!, all[first]!); // before the start, across the hole
  expect(storage.segments.list(0)).toEqual(segments);
  feed.cut(all[b + 5]!, all[b + 7]!);
  expect(storage.segments.list(0)).toHaveLength(3);
  feed.close();
});

it('does not cut before the first trade of the live segment, even in the millisecond of the trade before', async () => {
  // Guide (service): a segment's trades are never added again, or volumes would double. Trades j and j + 2 share a
  // millisecond and j + 1 is missing between the stored segment and the live one: it is in their hole already, and
  // a cut before j + 2 would make a second hole after j that loads it again.
  const { state, storage, starts, start, connect } = setup({
    ...hyperliquidLike,
    latest: (end) => all.slice(end - 200, end),
  });
  const j = all.findIndex((t, i) => t.ts > 8.15 * DAY && all[i + 2]!.ts === t.ts);
  const a = at(all[j]!.ts - 20 * SECOND);
  const end = j + 100;
  const recording = start();
  connect(recording, a, j + 1);
  // A reconnection without a snapshot that starts with j + 2.
  recording.recent.reconnect();
  for (let i = j + 2; i < end; i++) recording.recent.push(all[i]!);
  state.end = end;
  recording.feed.flush();
  const segments = storage.segments.list(0);
  expect(segments.slice(-2)).toMatchObject([
    { lastId: all[j]!.id, toTs: all[j]!.ts },
    { firstId: all[j + 2]!.id, fromTs: all[j]!.ts },
  ]);
  recording.feed.cut(all[j]!, all[j + 2]!);
  expect(storage.segments.list(0)).toEqual(segments);

  // The hole is filled once: every trade since the first stored one is counted once.
  await idle(recording.feed);
  expect(storage.segments.list(0)).toHaveLength(1);
  const trades = storage.bars.volumes(0, 0, 11 * DAY, 1).reduce((sum, row) => sum + row.trades, 0);
  expect(trades).toBe(end - all.indexOf(starts[0]!));
  recording.feed.close();
});

describe.each([
  ['Bybit', bybitLike],
  ['Hyperliquid', hyperliquidLike],
])('like %s', (_name, venue) => {
  it('continues without a hole after a reconnection that the snapshot shows lost nothing', () => {
    const { state, storage, starts, start, connect } = setup(venue);
    const [a, b, c] = [8.1 * DAY, 8.11 * DAY, 8.12 * DAY].map(at) as [number, number, number];
    const recording = start();
    connect(recording, a, b);
    connect(recording, b, c);
    expect(state.holes.filter(({ hole }) => hole.after)).toEqual([]);
    expect(starts).toHaveLength(1);
    expect(storage.segments.list(0)).toMatchObject([
      { firstId: starts[0]!.id, lastId: all[c - 1]!.id },
    ]);
    recording.feed.close();
  });

  it('keeps a hole the sources cannot fill as a gap, and tries again less and less often', async () => {
    const { state, storage, start, connect } = setup(venue);
    const [a, b] = [8.1 * DAY, 8.11 * DAY].map(at) as [number, number];
    const c = at(all[b]!.ts + 5 * MINUTE);
    const recording = start();
    connect(recording, a, b);
    connect(recording, c, c + 100);
    const attempts = () => state.holes.filter(({ hole }) => hole.after?.id === all[b - 1]!.id);
    await idle(recording.feed);
    expect(attempts()).toHaveLength(1);
    expect(String(attempts()[0]!.error)).toContain('no longer has trade');
    expect(recording.feed.status().error).toContain('Cannot load history');

    const lastTs = all[b - 1]!.ts;
    const nextTs = storage.segments.list(0).at(-1)!.fromTs;
    expect(nextTs).toBeGreaterThan(lastTs + 3 * MINUTE);
    expect(recording.feed.status().gaps).toContainEqual({ fromTs: lastTs, toTs: nextTs });
    // Nothing is stored for the missing time, not even empty bars.
    expect(storage.bars.range(0, lastTs + SECOND, nextTs - SECOND)).toEqual([]);

    // Attempts wait 30 s, then 60 s. They follow the waited-for hole with the fewest failures: with archives that
    // is the history before `a`, whose first attempt brought the archived days. Those are kept, and the attempt
    // is not counted as a failure, so the next one comes 30 s later again.
    const after = async (ms: number) => {
      clock.passedMs += ms;
      await idle(recording.feed);
      return attempts().length;
    };
    expect([await after(0), await after(31_000), await after(31_000), await after(30_000)]).toEqual(
      venue.hasArchives ? [1, 2, 3, 3] : [1, 2, 2, 3],
    );
    recording.feed.close();
  });

  it('cuts the segment where a snapshot has a trade the stream never brought, and loads it as a hole', async () => {
    const { state, storage, starts, start, connect } = setup(venue);
    const [a, b] = [8.1 * DAY, 8.11 * DAY].map(at) as [number, number];
    const [missed, c] = [b - 3, b + 15];
    const recording = start();
    // The connection loses one trade, and the snapshot of the next one has it.
    connect(recording, a, missed);
    for (let i = missed + 1; i < b; i++) recording.recent.push(all[i]!);
    connect(recording, b, c);
    const [before, after] = [all[missed - 1]!, all[missed + 1]!];
    const first = all.indexOf(starts[0]!);
    expect(storage.segments.list(0).slice(-2)).toMatchObject([
      { firstId: all[first]!.id, lastId: before.id, toTs: before.ts },
      { firstId: after.id, fromTs: after.ts, lastId: all[c - 1]!.id },
    ]);

    const attempts = () => state.holes.filter(({ hole }) => hole.after?.id === before.id);
    await idle(recording.feed);
    expect(attempts()).toHaveLength(1);
    expect(attempts()[0]!.hole.before).toEqual({ id: after.id, ts: after.ts });
    const bars = (source: Storage) => source.bars.range(0, all[first]!.ts, all[c - 1]!.ts + 1);
    if (venue.hasArchives) {
      // The latest trades still have it: the segment is whole again, and as in one pass.
      expect(attempts()[0]!.error).toBeUndefined();
      expect(storage.segments.list(0).at(-1)).toMatchObject({
        firstId: all[first]!.id,
        lastId: all[c - 1]!.id,
      });
      expect(bars(storage)).toEqual(bars(storeAll(all.slice(first, c))));
    } else {
      // The 10 latest trades no longer reach it: the hole stays a gap.
      expect(String(attempts()[0]!.error)).toContain('no longer has trade');
      expect(storage.segments.list(0).at(-1)).toMatchObject({ firstId: after.id });
    }
    recording.feed.close();
  });

  it('continues the stored segment after a restart within the reach of the snapshot', () => {
    const { state, storage, starts, start, connect } = setup(venue);
    const [a, b] = [8.1 * DAY, 8.11 * DAY].map(at) as [number, number];
    // The snapshot after the restart brings the trades from b to c, made while nothing was recording.
    const [c, end] = [b + 5, b + 105];
    let recording = start();
    connect(recording, a, b);
    recording.feed.close();
    recording = start();
    connect(recording, c, end);
    recording.feed.close();

    expect(state.holes.filter(({ hole }) => hole.after)).toEqual([]);
    expect(starts).toHaveLength(1);
    expect(storage.segments.list(0)).toHaveLength(1);
    // Everything since the first stored trade is stored as in one pass, series around the restart too.
    const expected = storeAll(all.slice(all.indexOf(starts[0]!), end));
    const lastTs = all[end - 1]!.ts;
    expect(dumpStored(storage, lastTs)).toEqual(dumpStored(expected, lastTs));
    const series = (source: Storage) =>
      source.ranks.range(0, 0).map(({ sizeClass: _, ...entry }) => entry);
    expect(series(storage)).toEqual(series(expected));
  });
});
