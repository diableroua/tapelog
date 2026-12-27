import { setImmediate } from 'node:timers/promises';
import { DAY, HOUR, MINUTE, type Trade } from '@tapelog/core';
import type { Exchange } from '@tapelog/exchanges';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Storage } from '../storage/index.ts';
import { clock, freezeClock, idle } from '../testing/clock.ts';
import { dumpStored, settledSeries as settledSeriesOf } from '../testing/compare.ts';
import {
  END,
  LIVE,
  NOW,
  afterBreak,
  all,
  at,
  exchange,
  isRanked,
  onePass,
  recorded,
  resume as passOn,
} from '../testing/failingFeed.ts';
import { market } from '../testing/market.ts';
import { openMemory } from '../testing/openMemory.ts';
import { afterShortPause } from '../testing/trades.ts';
import { storeAll } from '../testing/storeAll.ts';
import { Feed } from './Feed.ts';

/** Storing a day of trades takes a second or more. */
vi.setConfig({ testTimeout: 60_000 });

const end = all[END - 1]!.ts;

/** Trades after an interruption, saved every now and then as the service does. */
const send = (feed: Feed, from: number, to: number, trades = all) => {
  for (let i = from; i < to; i++) {
    feed.push(trades[i]!, i > from);
    if (i % 50 === 0) feed.flush();
  }
  feed.flush();
};
const resume = (feed: Feed, from: number, to: number) => {
  passOn(feed, from, to);
  feed.flush();
};
/** Flushes like the service does until nothing is loading, then checks that no hole is left and all is ranked. */
async function ready(storage: Storage, feed: Feed, firstTs = all[0]!.ts) {
  await idle(feed);
  expect(storage.segments.list(0)).toMatchObject([{ fromTs: firstTs }]);
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
}
/** Turns of the event loop, without flushing, until the condition holds. */
async function until(condition: () => boolean) {
  for (let i = 0; i < 10_000 && !condition(); i++) await setImmediate();
  expect(condition()).toBe(true);
}
/** Moves the clock on in steps, letting the feed work after each, until it is ranked and idle. */
async function rankedAfter(storage: Storage, feed: Feed, stepMs: number) {
  for (let i = 0; i < 50 && storage.ranks.firstUnrankedTs(0) !== null; i++) {
    clock.passedMs += stepMs;
    await idle(feed);
  }
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
  expect(feed.status().loadingTs).toBeNull();
}

const dump = (storage: Storage) => dumpStored(storage, end);
const settledSeries = (storage: Storage, joins: Trade[]) => settledSeriesOf(storage, joins, end);

beforeEach(() => {
  freezeClock(NOW);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

it('gives the same data as one pass when the stream breaks', async () => {
  const expected = onePass();
  const storage = recorded();
  const feed = new Feed({ storage, market, exchange });
  const [a, b] = [1.15, 1.17].map(at) as [number, number]; // trades from a to b are missed
  resume(feed, LIVE, a);
  send(feed, b, at(1.2));
  const broken = storage.series.since(0, all[b]!.ts);
  expect(broken.length).toBeGreaterThan(100);
  expect(broken.every((s) => s.sizeRank === null)).toBe(true);
  await ready(storage, feed);
  resume(feed, at(1.2), END);
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
  await ready(storage, feed);
  feed.flush();

  expect(dump(storage)).toEqual(dump(expected));
  // The first series after a join has no price before it and is not recorded, which can shift a percentile a little.
  const joins = [all[b]!];
  const [actual, reference] = [settledSeries(storage, joins), settledSeries(expected, joins)];
  const known = new Set(reference);
  expect(reference.length).toBeGreaterThan(500);
  expect(reference.some((s) => s.includes('"pushed"') && !s.includes('"revertedTs":null'))).toBe(
    true,
  );
  expect(actual.filter((s) => !known.has(s)).length).toBeLessThanOrEqual(reference.length * 0.01);
  expect(Math.abs(actual.length - reference.length)).toBeLessThanOrEqual(3);
});

it('asks for nothing before the first trade of a new ticker', async () => {
  const loadHole = vi.fn(exchange.loadHole);
  const storage = openMemory();
  const feed = new Feed({ storage, market, exchange: { ...exchange, loadHole } });
  feed.isConnected = true;
  const day = at(1);
  send(feed, 0, 100);
  await idle(feed);
  // The series wait for no load: they are ranked from the start.
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
  resume(feed, 100, day);
  // Traded for less than 24 h: large series are kept, but nothing is ranked or labelled yet.
  const warm = storage.series.since(0, 0);
  expect(warm.length).toBeGreaterThan(100);
  expect(warm.every((row) => row.sizeRank === null && row.label === null)).toBe(true);
  // The warm-up of 24 h began with the first trade.
  resume(feed, day, at(1.02));
  const coveredTs = all[0]!.ts + DAY + 10_000;
  expect(isRanked(storage, coveredTs, end)).toBe(true);
  await idle(feed);
  expect(loadHole).not.toHaveBeenCalled();
  expect(storage.segments.list(0)).toMatchObject([{ firstId: 1000, fromTs: all[0]!.ts }]);
  expect(feed.status()).toMatchObject({
    error: null,
    loadingTs: null,
    gaps: [{ fromTs: 0, toTs: all[0]!.ts }],
  });
});

it('a break of more than 1 h is a gap at once', async () => {
  const loadHole = vi.fn(exchange.loadHole);
  const storage = recorded();
  const feed = new Feed({ storage, market, exchange: { ...exchange, loadHole } });
  feed.isConnected = true;
  const c = all.findIndex((t) => t.ts > all[LIVE - 1]!.ts + HOUR);
  send(feed, c, c + 500);
  await idle(feed);
  resume(feed, c + 500, c + 1000);
  expect(loadHole).not.toHaveBeenCalled();
  expect(feed.status()).toMatchObject({
    error: null,
    loadingTs: null,
    gaps: [
      { fromTs: 0, toTs: all[0]!.ts },
      { fromTs: all[LIVE - 1]!.ts, toTs: all[c]!.ts },
    ],
  });
  // A new warm-up: large series are kept without ranks, and nothing waits.
  expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
  const after = storage.series.since(0, all[c]!.ts);
  expect(after.length).toBeGreaterThan(10);
  expect(after.length).toBeLessThan(storage.ranks.range(0, all[c]!.ts).length / 2);
  expect(after.every((row) => row.sizeRank === null && row.label === null)).toBe(true);
  expect(console.error).not.toHaveBeenCalled();
});

it(
  'ranks across a short hole it cannot fill like one pass without its trades',
  { timeout: 60_000 },
  async () => {
    const [b, mid] = [1.1, 1.15].map(at) as [number, number];
    const c = afterShortPause(all, b);
    const loadHole: Exchange['loadHole'] = () => {
      throw new Error('no trades');
    };
    const storage = recorded();
    const feed = new Feed({ storage, market, exchange: { ...exchange, loadHole } });
    feed.isConnected = true;
    resume(feed, LIVE, b);
    send(feed, c, mid); // ranked in a batch
    await rankedAfter(storage, feed, 600_000); // ranking waits for a few attempts to load the hole
    expect(storage.segments.list(0).map((segment) => segment.fromTs)).toEqual([
      all[0]!.ts,
      all[c]!.ts,
    ]);
    resume(feed, mid, END); // ranked trade by trade

    const expected = storeAll([...all.slice(0, b), ...all.slice(c, END)]);
    const joins = [all[c]!];
    const [actual, reference] = [settledSeries(storage, joins), settledSeries(expected, joins)];
    const known = new Set(reference);
    expect(reference.length).toBeGreaterThan(500);
    expect(actual.filter((s) => !known.has(s)).length).toBeLessThanOrEqual(reference.length * 0.01);
    expect(Math.abs(actual.length - reference.length)).toBeLessThanOrEqual(3);
    // No new warm-up: the series of the first hour after the hole have ranks.
    const firstHour = storage.series
      .since(0, all[c]!.ts)
      .filter((row) => row.knownTs < all[c]!.ts + 3600_000);
    expect(firstHour.length).toBeGreaterThan(20);
    expect(firstHour.every((row) => row.sizeRank !== null)).toBe(true);
  },
);

it('loses nothing when saving fails for a while', { timeout: 60_000 }, async () => {
  const storage = recorded();
  const feed = new Feed({ storage, market, exchange });
  const [b, c] = [1.1, 1.11].map(at) as [number, number];
  resume(feed, LIVE, b);
  await ready(storage, feed);
  const save = vi.spyOn(storage, 'save').mockImplementation(() => {
    throw new Error('disk is full');
  });
  resume(feed, b, c);
  expect(feed.status().error).toBe('Cannot save data: disk is full');
  save.mockRestore();
  resume(feed, c, END);
  expect(feed.status().error).toBeNull();
  await ready(storage, feed);
  expect(dump(storage)).toEqual(dump(onePass()));
});

it(
  'continues the stored segment after a restart whose first trade is next',
  { timeout: 60_000 },
  async () => {
    const storage = recorded();
    const b = at(1.1);
    const before = new Feed({ storage, market, exchange });
    resume(before, LIVE, b);
    await ready(storage, before);
    before.close();
    const loadHole = vi.fn(exchange.loadHole);
    const after = new Feed({ storage, market, exchange: { ...exchange, loadHole } });
    expect(after.after).toEqual({ id: all[b - 1]!.id, ts: all[b - 1]!.ts });
    resume(after, b, END);
    await ready(storage, after);
    expect(loadHole).not.toHaveBeenCalled();

    const expected = onePass();
    expect(dump(storage)).toEqual(dump(expected));
    // Series and their ranks around the restart are as in one pass.
    expect(settledSeries(storage, [])).toEqual(settledSeries(expected, []));
  },
);

it('reports a failed load and tries again later', { timeout: 60_000 }, async () => {
  const loadHole = vi.fn(exchange.loadHole).mockImplementationOnce(() => {
    throw new Error('no connection');
  });
  const storage = recorded();
  const feed = new Feed({ storage, market, exchange: { ...exchange, loadHole } });
  send(feed, afterBreak(LIVE, 40 * MINUTE), at(1.09));
  await idle(feed);
  expect(feed.status().error).toBe('Cannot fill a gap: no connection');
  expect(loadHole).toHaveBeenCalledTimes(1);
  clock.passedMs += 31_000;
  await ready(storage, feed);
  expect(feed.status()).toMatchObject({ error: null, loadingTs: null });
});

it('saves nothing after it is closed', async () => {
  const storage = recorded();
  const loadHole: Exchange['loadHole'] = async function* (instrument, hole) {
    for await (const trades of exchange.loadHole(instrument, hole)) {
      clock.passedMs += 2000; // every batch is due for saving
      yield trades;
    }
  };
  const feed = new Feed({ storage, market, exchange: { ...exchange, loadHole } });
  send(feed, afterBreak(LIVE, 50 * MINUTE), at(1.09));
  expect(feed.status().loadingTs).not.toBeNull();
  feed.close();
  const dumped = dump(storage);
  for (let i = 0; i < 100; i++) await setImmediate(); // loading goes on between turns, as long as it is not stopped
  expect(dump(storage)).toEqual(dumped);
  expect(feed.status()).toMatchObject({ loadingTs: null, error: null });
});

it(
  'lets timers and live trades in while a hole is loaded, ranked and settled',
  { timeout: 60_000 },
  async () => {
    const storage = openMemory();
    const feed = new Feed({ storage, market, exchange });
    // A new ticker whose series have no ranks yet. Ranking pauses after every 10 000 of them, and settling after
    // every hour.
    const [b, stop] = [0.7, 0.75].map(at) as [number, number];
    freezeClock(0.8 * DAY);
    const from = afterBreak(b, 50 * MINUTE);
    passOn(feed, 0, b);
    send(feed, from, stop);
    /** What the feed was doing each time a timer ran. */
    const seen = new Set<string>();
    let next = stop;
    await new Promise<void>((resolve) => {
      const timer = setInterval(() => {
        const { loadingTs } = feed.status();
        if (loadingTs === null) {
          clearInterval(timer);
          resolve();
          return;
        }
        if (loadingTs < all[from]!.ts) seen.add('loading');
        else seen.add(storage.ranks.firstUnrankedTs(0) === null ? 'settling' : 'ranking');
        if (next < stop + 100) feed.push(all[next++]!, true);
      }, 0);
    });
    expect([...seen]).toEqual(['loading', 'ranking', 'settling']);
    await idle(feed);
    expect(storage.segments.list(0)).toMatchObject([{ firstId: 1000, lastId: all[next - 1]!.id }]);
  },
);

it('loads nothing before the first trade', () => {
  const feed = new Feed({ storage: openMemory(), market, exchange });
  expect(feed.flush()).toEqual([]);
  expect(feed.status()).toMatchObject({
    lastTs: null,
    price: null,
    loadingTs: null,
    gaps: [{ fromTs: 0, toTs: NOW }],
  });
});

it(
  'keeps all volume when saving fails just before ranking starts',
  { timeout: 60_000 },
  async () => {
    const storage = recorded();
    const feed = new Feed({ storage, market, exchange });
    const [a, b] = [1.06, 1.1].map(at) as [number, number];
    const { segments, save } = storage;
    const join = segments.join.bind(segments);
    const failing = vi.spyOn(storage, 'save');
    vi.spyOn(segments, 'join').mockImplementationOnce((left, right) => {
      join(left, right);
      failing.mockImplementationOnce(() => {
        throw new Error('disk is full');
      });
    });
    send(feed, a, b);
    for (let i = b; i < b + 10; i++) feed.push(all[i]!, true); // not saved yet when loading ends
    await until(() => feed.status().error === 'Cannot save data: disk is full');
    failing.mockImplementation(save);
    resume(feed, b + 10, END);
    await ready(storage, feed);
    expect(dump(storage)).toEqual(dump(onePass()));
  },
);

it('fills the holes it can and ranks again 24 h after one it does not try', async () => {
  const storage = openMemory();
  const asked: number[] = [];
  const loadHole: Exchange['loadHole'] = (instrument, hole) => {
    asked.push(Number(hole.before.id) - 1000);
    return exchange.loadHole(instrument, hole);
  };
  const feed = new Feed({ storage, market, exchange: { ...exchange, loadHole } });
  feed.isConnected = true;
  const [a, b, c, d] = [0.01, 0.08, 0.1, 0.11].map(at) as [number, number, number, number];
  const last = at(1.15);
  freezeClock(0.12 * DAY);
  send(feed, 0, a);
  send(feed, b, c); // after 1.7 h
  send(feed, d, d + 200);
  await idle(feed);
  expect(asked).toEqual([d]);
  expect(feed.status().error).toBeNull();
  expect(storage.segments.list(0)).toMatchObject([{ fromTs: all[0]!.ts }, { fromTs: all[b]!.ts }]);

  clock.passedMs += DAY;
  resume(feed, d + 200, last);
  await idle(feed);
  // The hole stays visible, and nobody asks for it.
  expect(feed.status().error).toBeNull();
  expect(feed.status().gaps).toEqual([
    { fromTs: 0, toTs: all[0]!.ts },
    { fromTs: all[a - 1]!.ts, toTs: all[b]!.ts },
  ]);
  expect(asked).toEqual([d]);
  const coveredTs = all[b]!.ts + DAY;
  const series = storage.series.since(0, 0);
  const hasRank = (row: (typeof series)[number]) => row.sizeRank !== null;
  expect(series.filter((row) => row.knownTs < coveredTs).some(hasRank)).toBe(false);
  expect(series.filter((row) => row.knownTs > coveredTs + 10_000).every(hasRank)).toBe(true);
  expect(series.some((row) => row.label)).toBe(true);
});

/** Pairs of trades with pauses longer than the time in which a series is settled. */
const quiet: Trade[] = [];
for (let ts = 0, i = 0; i < 400; i++) {
  ts += 340_000 + (i % 7) * 20_000;
  for (const [delay, move] of [
    [0, 0],
    [10, 5],
    [5000, 2],
  ] as const) {
    quiet.push({
      id: 1000 + quiet.length,
      ts: ts + delay,
      price: 50_000 + (i % 5) + move,
      qty: 1 + (i % 9),
      side: 1,
    });
  }
}
const aftermathOf = (storage: Storage) =>
  storage.series.since(0, 0).map((row) => [row.knownTs, row.side, row.ret10]);

it('learns what happened after series of a quiet ticker', async () => {
  const storage = openMemory();
  const feed = new Feed({ storage, market, exchange });
  send(feed, 0, 10, quiet);
  await ready(storage, feed, quiet[0]!.ts);
  for (const trade of quiet.slice(10)) {
    feed.push(trade, true);
    feed.flush();
  }
  const live = new Map(aftermathOf(storage).map(([ts, side, ret10]) => [`${ts}:${side}`, ret10]));
  const known = aftermathOf(storeAll(quiet)).filter(([, , ret10]) => ret10 !== null);
  expect(known.length).toBeGreaterThan(5);
  for (const [ts, side, ret10] of known) expect(live.get(`${ts}:${side}`)).toBe(ret10);
});

it('settles series again when trades after them are loaded late', { timeout: 60_000 }, async () => {
  let isAvailable = true;
  let refused = 0;
  const storage = recorded();
  const loadHole: Exchange['loadHole'] = (instrument, hole) => {
    if (!isAvailable && ++refused) throw new Error('no connection');
    return exchange.loadHole(instrument, hole);
  };
  const feed = new Feed({ storage, market, exchange: { ...exchange, loadHole } });
  const b = at(1.06);
  const c = all.findIndex((trade) => trade.ts > all[b]!.ts + 120_000);
  resume(feed, LIVE, b);
  await ready(storage, feed);
  isAvailable = false;
  send(feed, c, at(1.07));
  // A short hole is not shown as an error, but it is logged when the attempt ends.
  await idle(feed);
  expect(console.error).toHaveBeenCalledWith(
    'Binance usdm BTCUSDT',
    'Cannot fill a gap',
    expect.anything(),
  );
  expect(refused).toBe(1);
  isAvailable = true;
  clock.passedMs += 3600_000;
  await ready(storage, feed);
  feed.flush();
  const near = (source: Storage) =>
    source.series
      .since(0, all[b]!.ts - 300_000)
      .filter((row) => row.knownTs < all[b - 5]!.ts)
      .map((row) => [row.knownTs, row.ret10, row.ret60, row.ret300, row.revertedTs]);
  expect(near(storage).length).toBeGreaterThan(3);
  expect(near(storage)).toEqual(near(onePass()));
});

it('joins prices of a second that was loaded in two parts', async () => {
  const start = NOW - HOUR;
  const trades = [101, 102, 99, 103, 102].map((price, i) => ({
    id: 1000 + i,
    ts: start + i * 100,
    price,
    qty: 1,
    side: 1 as const,
  }));
  const storage = openMemory();
  const loadHole: Exchange['loadHole'] = async function* (_, { after, before }) {
    yield trades.slice(Number(after!.id) - 999, Number(before.id) - 1000);
  };
  const feed = new Feed({ storage, market, exchange: { ...exchange, loadHole } });
  feed.push(trades[0]!, false);
  feed.push(trades[2]!, false);
  feed.flush();
  feed.push(trades[4]!, false);
  feed.flush();
  await ready(storage, feed, start);
  expect(storage.bars.range(0, 0, start + 1000)).toEqual([
    { ts: start, open: 101, high: 103, low: 99, close: 102 },
  ]);
  expect(
    storage.bars.volumes(0, 0, start + 60_000, 1).reduce((sum, row) => sum + row.trades, 0),
  ).toBe(5);
});

it('saves the second shared with live trades once, even when loading is slow', async () => {
  const start = NOW - HOUR;
  const trades = [101, 102, 99, 103].map((price, i) => ({
    id: 1000 + i,
    ts: start + i * 100,
    price,
    qty: 1,
    side: 1 as const,
  }));
  let now = NOW;
  vi.spyOn(Date, 'now').mockImplementation(() => {
    now += 2000; // every batch is due for saving
    return now;
  });
  const storage = openMemory();
  const loadHole: Exchange['loadHole'] = async function* () {
    for (const trade of trades.slice(1, 3)) yield [trade];
  };
  const feed = new Feed({ storage, market, exchange: { ...exchange, loadHole } });
  feed.push(trades[0]!, false);
  feed.push(trades[3]!, false);
  feed.flush();
  await ready(storage, feed, start);
  expect(storage.bars.range(0, 0, start + 1000)).toEqual([
    { ts: start, open: 101, high: 103, low: 99, close: 103 },
  ]);
});

it('shows the part of a hole loaded so far in its status, before the hole is done', async () => {
  const start = NOW - HOUR;
  const trades = Array.from({ length: 5 }, (_, i) => ({
    id: 1000 + i,
    ts: start + i * 60_000,
    price: 100,
    qty: 1,
    side: 1 as const,
  }));
  const storage = openMemory();
  const seen: number[] = [];
  const feed = new Feed({
    storage,
    market,
    exchange: {
      ...exchange,
      async *loadHole() {
        for (const trade of trades.slice(1, 4)) {
          yield [trade];
          clock.passedMs += 2000; // the next batch is due for saving
          seen.push(feed.status().gaps.at(-1)!.fromTs);
        }
      },
    },
  });
  feed.isConnected = true;
  feed.push(trades[0]!, false);
  feed.push(trades[4]!, false);
  feed.flush();
  await ready(storage, feed, start);
  // The first batch is kept back; from the second on each is saved, and the gap starts after it.
  expect(seen).toEqual([start, trades[2]!.ts, trades[3]!.ts]);
  expect(feed.status().gaps).toEqual([{ fromTs: 0, toTs: start }]);
});

it('gives the same ranks when the first attempts to load fail', { timeout: 60_000 }, async () => {
  let attempts = 0;
  const loadHole: Exchange['loadHole'] = (instrument, hole) => {
    if (++attempts <= 2) throw new Error('no connection');
    return exchange.loadHole(instrument, hole);
  };
  const storage = recorded();
  const feed = new Feed({ storage, market, exchange: { ...exchange, loadHole } });
  feed.isConnected = true; // failures without a connection are not counted
  const a = afterBreak(LIVE, 40 * MINUTE);
  send(feed, a, END);
  const tryAfter = async (sec: number) => {
    clock.passedMs = sec * 1000;
    await idle(feed);
    return attempts;
  };
  await idle(feed);
  expect(attempts).toBe(1);
  const after = storage.series.since(0, all[a]!.ts);
  expect(after.length).toBeGreaterThan(100);
  expect(after.every((row) => row.sizeRank === null)).toBe(true);
  expect(await tryAfter(31)).toBe(2);
  expect(await tryAfter(62)).toBe(2); // the delay has doubled
  expect(await tryAfter(92)).toBe(3);
  await ready(storage, feed);
  expect(dump(storage)).toEqual(dump(onePass()));
  const [actual, reference] = [storage, onePass()].map(
    (source) => new Set(settledSeries(source, [all[a]!])),
  );
  expect([...reference!].filter((row) => !actual!.has(row)).length).toBeLessThanOrEqual(
    reference!.size * 0.01,
  );
  expect(Math.abs(actual!.size - reference!.size)).toBeLessThanOrEqual(3);
});
