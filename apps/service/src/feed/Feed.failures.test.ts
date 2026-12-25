import { setTimeout as sleep } from 'node:timers/promises';
import { DAY } from '@tapelog/core';
import { HistoryLimit, type Exchange } from '@tapelog/exchanges';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { openStorage, type Storage } from '../storage/index.ts';
import { clock, freezeClock, idle } from '../testing/clock.ts';
import { market } from '../testing/market.ts';
import { storeAll } from '../testing/storeAll.ts';
import { afterShortPause, makeTrades } from '../testing/trades.ts';
import { Feed } from './Feed.ts';

/** Rare coincidences of errors, interruptions and steps of loading and ranking. */
vi.setConfig({ testTimeout: 60_000 });

const all = makeTrades(9.8);
/** Index of the first trade of a burst, so that no series is cut. */
const at = (day: number) =>
  all.findIndex((t, i) => t.ts > day * DAY && t.ts - all[i - 1]!.ts > 500);

const exchange: Exchange = {
  name: 'Binance',
  type: 'usdm',
  listTickers: async () => [],
  openStream: () => () => {},
  async *loadHole(_, { after, before, fromTs }) {
    const to = Number(before.id) - 1000;
    const from = after ? Number(after.id) - 999 : all.findIndex((t) => t.ts >= fromTs);
    for (let i = from; i < to; i += 5000) yield all.slice(i, Math.min(i + 5000, to));
  },
};
const never: Exchange['loadHole'] = async function* () {
  await sleep(1e6, undefined, { ref: false });
  yield [];
};

function start(storage: Storage, loadHole = exchange.loadHole) {
  const feed = new Feed({ storage, market, exchange: { ...exchange, loadHole } });
  feed.isConnected = true;
  return feed;
}
/** The first trade comes after an interruption. */
const push = (feed: Feed, from: number, to: number) => {
  for (let i = from; i < to; i++) feed.push(all[i]!, i > from);
};
const passHours = (hours: number) => {
  clock.passedMs += hours * 3600_000;
};

/** Enough failed attempts to give up a hole. */
async function keepTrying(feed: Feed) {
  for (let i = 0; i < 6; i++) {
    passHours(0.6);
    await idle(feed);
  }
}

const countTrades = (storage: Storage) =>
  storage.bars.volumes(0, 0, 11 * DAY, 1).reduce((sum, row) => sum + row.trades, 0);
const ranked = (storage: Storage, from: number, to: number) =>
  storage.series
    .since(0, all[from]!.ts)
    .filter((row) => row.knownTs < all[to]!.ts && row.sizeRank !== null)
    .map((row) => `${row.knownTs}:${row.side}`);

beforeEach(() => {
  freezeClock();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

let stored: Storage;
/**
 * All trades stored in one pass: the tests only read it. Series known before the end of a shorter recording are the
 * same in it, as nothing is calculated from later trades. Built before the tests, as it takes seconds, so that it
 * does not count against the limit of whichever test needs it first; nothing in it reads the clock.
 */
beforeAll(() => {
  stored = storeAll(all);
}, 60_000);
const onePass = () => stored;

/** The first series after a join is not recorded, which can shift a percentile a little. */
function expectAlmostAll(storage: Storage, from: number, to: number) {
  const reference = ranked(onePass(), from, to);
  const actual = new Set(ranked(storage, from, to));
  expect(reference.length).toBeGreaterThan(100);
  expect(reference.filter((key) => !actual.has(key)).length).toBeLessThanOrEqual(
    reference.length * 0.02,
  );
}

it('loses nothing when saving fails between two steps of ranking', async () => {
  const storage = openStorage(':memory:');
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
  const storage = openStorage(':memory:');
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
  const storage = openStorage(':memory:');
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
  const storage = openStorage(':memory:');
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
  const storage = openStorage(':memory:');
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
  const storage = openStorage(':memory:');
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
  const storage = openStorage(':memory:');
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
  const feed = start(openStorage(':memory:'), () => {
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
  const storage = openStorage(':memory:');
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
  const storage = openStorage(':memory:');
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

/**
 * A feed whose loader gives nothing for the holes before the given trades until `canFill` is set, or with
 * `isPartial` gives a part of one and fails, or with `isJoinOnly` a trade of the second shared with the stored ones.
 */
function withShortHoles(storage: Storage, ...before: number[]) {
  const state = {
    asks: [] as { index: number; ms: number }[],
    canFill: false,
    isPartial: false,
    isJoinOnly: false,
    onAsk: () => {},
  };
  const feed = start(storage, async function* (instrument, hole) {
    const index = before.find((i) => Number(hole.before.id) === all[i]!.id);
    if (index === undefined) {
      yield* exchange.loadHole(instrument, hole);
      return;
    }
    state.asks.push({ index, ms: clock.passedMs });
    state.onAsk();
    if (state.isPartial) {
      const from = Number(hole.after!.id) - 999;
      yield all.slice(from, from + 5);
      yield all.slice(from + 5, from + 10);
      throw new Error('cut off');
    }
    if (state.isJoinOnly) {
      const ts = hole.before.ts - (hole.before.ts % 1000);
      yield [{ ...all[index - 1]!, ts }];
      throw new Error('has no trade after the hole');
    }
    if (!state.canFill) throw new Error('no trades');
    yield* exchange.loadHole(instrument, hole);
  });
  const asked = (index = before[0]) =>
    state.asks.filter((ask) => ask.index === index).map((ask) => ask.ms);
  return { feed, state, asked };
}
const isRanked = (storage: Storage, fromTs: number, toTs: number) => {
  const rows = storage.series.since(0, fromTs).filter((row) => row.knownTs < toTs);
  expect(rows.length).toBeGreaterThan(0);
  return rows.every((row) => row.sizeRank !== null);
};
/** Steps of 10 s until the hole has been asked for `count` times, checking that series wait meanwhile. */
async function waitAttempts(storage: Storage, feed: Feed, asked: () => number[], count: number) {
  while (asked().length < count) {
    expect(storage.ranks.firstUnrankedTs(0)).not.toBeNull();
    clock.passedMs += 10_000;
    await idle(feed);
  }
}

it('waits for a short hole for attempts at 0, 30 and 90 s, then ranks across it and keeps trying it', async () => {
  const storage = openStorage(':memory:');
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
  const storage = openStorage(':memory:');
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
  const storage = openStorage(':memory:');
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
  const storage = openStorage(':memory:');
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
    const storage = openStorage(':memory:');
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
  const storage = openStorage(':memory:');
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
  const storage = openStorage(':memory:');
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
  const storage = openStorage(':memory:');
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

it('does not count an attempt for a hole that a failed save makes meanwhile', async () => {
  const storage = openStorage(':memory:');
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
  const storage = openStorage(':memory:');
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
  const storage = openStorage(':memory:');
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
  const storage = openStorage(':memory:');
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
  const storage = openStorage(':memory:');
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
  const storage = openStorage(':memory:');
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
  const storage = openStorage(':memory:');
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
  const storage = openStorage(':memory:');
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
  const storage = openStorage(':memory:');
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

    const continued = openStorage(':memory:');
    const feed = await fillLate(continued);
    for (let i = mid; i < end; i++) feed.push(all[i]!, true);
    await idle(feed);
    const expected = ranksAfter(continued, mid);
    continued.close();

    const restarted = openStorage(':memory:');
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
  const storage = openStorage(':memory:');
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
  const storage = openStorage(':memory:');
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

it('logs a repeated error of loading as one line after the first full log', async () => {
  const storage = openStorage(':memory:');
  const [a, b, c, end] = [8.2, 8.5, 8.6, 8.7].map(at) as [number, number, number, number];
  let asked = 0;
  const feed = start(storage, async function* (instrument, hole) {
    if (!hole.after) return yield* exchange.loadHole(instrument, hole);
    asked++;
    if (asked >= 5) {
      const code = asked === 7 ? 'ECONNRESET' : 'ENOTFOUND';
      throw new TypeError('fetch failed', {
        cause: Object.assign(new Error(`getaddrinfo ${code}`), { code }),
      });
    }
    throw new Error(asked === 3 ? 'socket hang up' : 'keeps no trade history');
  });
  const log = vi.mocked(console.error);
  push(feed, a, b);
  push(feed, c, end);
  while (asked < 8) {
    passHours(0.5);
    await idle(feed);
  }
  const logged = log.mock.calls.filter((args) =>
    String(args.slice(1).join(' ')).includes('Cannot load history'),
  );
  expect(logged).toHaveLength(8);
  const isFull = [true, false, true, false, true, false, true, false];
  expect(logged.map((args) => args.at(-1) instanceof Error)).toEqual(isFull);
  expect(logged[1]).toEqual([
    'Binance usdm BTCUSDT',
    'Cannot load history: keeps no trade history',
  ]);
  // The same error with another cause is new: logged in full.
  expect(logged[5]).toEqual([
    'Binance usdm BTCUSDT',
    'Cannot load history: fetch failed (ENOTFOUND)',
  ]);
  expect((logged[6]!.at(-1) as Error).cause).toMatchObject({ code: 'ECONNRESET' });
  expect(logged[7]).toEqual([
    'Binance usdm BTCUSDT',
    'Cannot load history: fetch failed (ENOTFOUND)',
  ]);
});

/** What was logged about loading: the text of every call and whether it had an error, so a stack. */
const loadingLog = () =>
  vi
    .mocked(console.error)
    .mock.calls.filter((args) => /Cannot load history|History is incomplete/.test(args.join(' ')))
    .map((args) => [args.slice(0, 2).join(' '), args.some((arg) => arg instanceof Error)]);

it('logs a limit of the exchange once without a stack, though the time in its message changes', async () => {
  const storage = openStorage(':memory:');
  const [a, b, c, d, e, end] = [8.2, 8.5, 8.6, 8.7, 8.8, 8.9].map(at) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  let asked = 0;
  let canFill = false;
  const feed = start(storage, async function* (instrument, hole) {
    if (!hole.after || canFill) return yield* exchange.loadHole(instrument, hole);
    asked++;
    if (asked === 3) throw new Error('socket hang up');
    throw new HistoryLimit(`trades only since ${asked}`, { limit: 'no archive yet' });
  });
  const line = ['Binance usdm BTCUSDT History is incomplete: no archive yet; the gap stays', false];
  push(feed, a, b);
  push(feed, c, d);
  while (asked < 5) {
    passHours(0.5);
    await idle(feed);
    // The status follows the message, also when nothing is logged.
    const shown = asked === 3 ? 'socket hang up' : `trades only since ${asked}`;
    expect(feed.status().error).toBe(`Cannot load history: ${shown}`);
  }
  // A failure in between keeps its stack and does not make the limit new.
  expect(loadingLog()).toEqual([line, ['Binance usdm BTCUSDT Cannot load history', true]]);

  canFill = true;
  passHours(0.5);
  await idle(feed);
  expect(feed.status().error).toBeNull();
  canFill = false;
  push(feed, e, end);
  await idle(feed);
  // The gap was filled: another one is a new situation.
  expect(loadingLog().slice(2)).toEqual([line]);
});

it('says that a gap is filled only when it is still tried 30 min after its trades appear', async () => {
  const [a, b, c, end] = [8.2, 8.5, 8.6, 8.7].map(at) as [number, number, number, number];
  const lastTryTs = all[c]!.ts + DAY - 30 * 60_000;
  const said = [];
  for (const availableTs of [lastTryTs, lastTryTs + 1]) {
    vi.mocked(console.error).mockClear();
    const feed = start(openStorage(':memory:'), async function* (instrument, hole) {
      if (!hole.after) return yield* exchange.loadHole(instrument, hole);
      throw new HistoryLimit('no archive', { limit: 'no archive yet', availableTs });
    });
    push(feed, a, b);
    push(feed, c, end);
    await idle(feed);
    said.push(...loadingLog().map(([text]) => String(text).split('; ')[1]));
  }
  expect(said).toEqual([
    'the gap is filled then',
    'the gap may stay, as it is tried only until 24 h after it are stored',
  ]);
});

it('logs a failure of one hole in full beside the limit of another', async () => {
  const [a, b, c, d, e, end] = [8.2, 8.4, 8.5, 8.6, 8.7, 8.8].map(at) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const feed = start(openStorage(':memory:'), async function* (instrument, hole) {
    if (!hole.after) return yield* exchange.loadHole(instrument, hole);
    if (hole.before.id === all[c]!.id)
      throw new HistoryLimit('no archive', { limit: 'no archive yet' });
    throw new Error('socket hang up');
  });
  push(feed, a, b);
  push(feed, c, d);
  push(feed, e, end);
  await idle(feed);
  expect(loadingLog()).toEqual([
    ['Binance usdm BTCUSDT History is incomplete: no archive yet; the gap stays', false],
    ['Binance usdm BTCUSDT Cannot load history', true],
  ]);
  expect(feed.status().error).toBe('Cannot load history: no archive');
});
