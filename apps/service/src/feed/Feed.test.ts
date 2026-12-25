import { setImmediate } from 'node:timers/promises';
import { DAY, type Trade } from '@tapelog/core';
import type { Exchange } from '@tapelog/exchanges';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { openStorage, type Storage } from '../storage/index.ts';
import { CLOCK_START, clock, freezeClock, idle } from '../testing/clock.ts';
import { dumpStored, settledSeries as settledSeriesOf } from '../testing/compare.ts';
import { market } from '../testing/market.ts';
import { afterShortPause, makeTrades } from '../testing/trades.ts';
import { storeAll } from '../testing/storeAll.ts';
import { Feed } from './Feed.ts';

/** History starts 8 days before the last day, so day 8 is the first that is only live. */
const all = makeTrades(8.4);
const end = all.at(-1)!.ts;
/** Index of the first trade of a burst, so that no series is cut. */
const burstAt = (share: number) =>
  all.findIndex((t, i) => i > all.length * share && t.ts - all[i - 1]!.ts > 500);

const exchange: Exchange = {
  name: 'Binance',
  type: 'usdm',
  listTickers: async () => [],
  openStream: () => () => {},
  async *loadHole(_, { after, before }) {
    const from = after ? Number(after.id) + 1 - 1000 : 0;
    const to = Number(before.id) - 1000;
    for (let i = from; i < to; i += 5000) yield all.slice(i, Math.min(i + 5000, to));
  },
};

const send = (feed: Feed, from: number, to: number, trades = all) => {
  for (let i = from; i < to; i++) {
    feed.push(trades[i]!, i > from);
    if (i % 50 === 0) feed.flush();
  }
  feed.flush();
};
const resume = (feed: Feed, from: number, to: number) => {
  for (let i = from; i < to; i++) feed.push(all[i]!, true);
  feed.flush();
};
/** Flushes like the service does until nothing is loading, then checks that history is complete and ranked. */
async function ready(storage: Storage, feed: Feed) {
  await idle(feed);
  expect(storage.segments.list(0)).toMatchObject([{ fromTs: 0 }]);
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

let stored: Storage;
/**
 * All trades stored in one pass: the tests only read it. Built before the tests, as it takes seconds, so that it does
 * not count against the limit of whichever test needs it first; nothing in it reads the clock.
 */
beforeAll(() => {
  stored = storeAll(all);
}, 60_000);
const onePass = () => stored;
beforeEach(() => {
  freezeClock();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

it(
  'gives the same data as one pass when the stream starts late and breaks',
  { timeout: 60_000 },
  async () => {
    const expected = onePass();
    const storage = openStorage(':memory:');
    const feed = new Feed({ storage, market, exchange });
    const [a, b, c, d] = [0.962, 0.97, 0.975, 0.98].map(burstAt) as [
      number,
      number,
      number,
      number,
    ];
    send(feed, a, b);
    expect(storage.series.since(0, 0).every((s) => s.sizeRank === null)).toBe(true);
    await ready(storage, feed);
    resume(feed, b, c);
    expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
    send(feed, d, all.length); // trades from c to d were missed
    await ready(storage, feed);
    feed.flush();

    expect(dump(storage)).toEqual(dump(expected));
    // The first series after a join has no price before it and is not recorded, which can shift a percentile a little.
    const joins = [all[a]!, all[d]!];
    const [actual, reference] = [settledSeries(storage, joins), settledSeries(expected, joins)];
    const known = new Set(reference);
    expect(reference.length).toBeGreaterThan(500);
    expect(reference.some((s) => s.includes('"pushed"') && !s.includes('"revertedTs":null'))).toBe(
      true,
    );
    expect(actual.filter((s) => !known.has(s)).length).toBeLessThanOrEqual(reference.length * 0.01);
    expect(Math.abs(actual.length - reference.length)).toBeLessThanOrEqual(3);
  },
);

it(
  'ranks across a short hole it cannot fill like one pass without its trades',
  { timeout: 60_000 },
  async () => {
    const [a, b, mid] = [0.9, 0.93, 0.96].map(burstAt) as [number, number, number];
    const c = afterShortPause(all, b);
    const loadHole: Exchange['loadHole'] = (instrument, hole) => {
      if (Number(hole.after?.id) === all[b - 1]!.id) throw new Error('no trades');
      return exchange.loadHole(instrument, hole);
    };
    const storage = openStorage(':memory:');
    const feed = new Feed({ storage, market, exchange: { ...exchange, loadHole } });
    feed.isConnected = true;
    send(feed, a, b);
    send(feed, c, mid); // ranked in a batch
    await rankedAfter(storage, feed, 600_000); // ranking waits for a few attempts to load the hole
    expect(storage.segments.list(0).map((segment) => segment.fromTs)).toEqual([-DAY, all[c]!.ts]);
    resume(feed, mid, all.length); // ranked trade by trade

    const expected = storeAll([...all.slice(0, b), ...all.slice(c)]);
    const joins = [all[a]!, all[c]!];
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
  const storage = openStorage(':memory:');
  const feed = new Feed({ storage, market, exchange });
  const [a, b, c] = [0.97, 0.98, 0.985].map(burstAt) as [number, number, number];
  send(feed, a, b);
  await ready(storage, feed);
  const save = vi.spyOn(storage, 'save').mockImplementation(() => {
    throw new Error('disk is full');
  });
  resume(feed, b, c);
  expect(feed.status().error).toBe('Cannot save data: disk is full');
  save.mockRestore();
  resume(feed, c, all.length);
  expect(feed.status().error).toBeNull();
  await ready(storage, feed);
  expect(dump(storage)).toEqual(dump(onePass()));
});

it(
  'continues the stored segment after a restart whose first trade is next',
  { timeout: 60_000 },
  async () => {
    const storage = openStorage(':memory:');
    const [a, b] = [0.97, 0.98].map(burstAt) as [number, number];
    const before = new Feed({ storage, market, exchange });
    send(before, a, b);
    await ready(storage, before);
    before.close();
    const loadHole = vi.fn(exchange.loadHole);
    const after = new Feed({ storage, market, exchange: { ...exchange, loadHole } });
    expect(after.after).toEqual({ id: all[b - 1]!.id, ts: all[b - 1]!.ts });
    resume(after, b, all.length);
    await ready(storage, after);
    expect(loadHole).not.toHaveBeenCalled();

    const expected = onePass();
    expect(dump(storage)).toEqual(dump(expected));
    // Series and their ranks around the restart are as in one pass. Only the start of the stream is a join.
    expect(settledSeries(storage, [all[a]!])).toEqual(settledSeries(expected, [all[a]!]));
  },
);

it('reports a failed load and tries again later', { timeout: 60_000 }, async () => {
  const loadHole = vi.fn(exchange.loadHole).mockImplementationOnce(() => {
    throw new Error('no connection');
  });
  const storage = openStorage(':memory:');
  const feed = new Feed({ storage, market, exchange: { ...exchange, loadHole } });
  send(feed, burstAt(0.99), all.length);
  await idle(feed);
  expect(feed.status().error).toBe('Cannot load history: no connection');
  expect(loadHole).toHaveBeenCalledTimes(1);
  clock.passedMs += 31_000;
  await ready(storage, feed);
  expect(feed.status()).toMatchObject({ error: null, loadingTs: null });
});

it(
  'does not ask again for history older than the first trade of a ticker',
  { timeout: 60_000 },
  async () => {
    const loadHole = vi.fn(exchange.loadHole);
    const storage = openStorage(':memory:');
    const feed = new Feed({ storage, market, exchange: { ...exchange, loadHole } });
    const listed = all.slice(burstAt(0.9)).map((trade, i) => ({ ...trade, id: 1000 + i }));
    loadHole.mockImplementation(async function* (_, { before }) {
      yield listed.slice(0, Number(before.id) - 1000);
    });
    const start = Math.floor(listed.length / 2);
    for (const trade of listed.slice(start)) feed.push(trade, trade.id !== 1000 + start);
    feed.flush();
    await ready(storage, feed);
    expect(loadHole).toHaveBeenCalledTimes(1);
    expect(storage.segments.list(0)).toMatchObject([{ firstId: 1000, fromTs: 0 }]);
    expect(storage.bars.range(0, 0, end)[0]!.ts).toBeGreaterThan(0.85 * end);
    // Traded for less than 24 h: large series are kept, but nothing is ranked or labelled yet.
    const series = storage.series.since(0, 0);
    expect(series.length).toBeGreaterThan(100);
    expect(series.every((row) => row.sizeRank === null && row.label === null)).toBe(true);
  },
);

it('accepts that nothing was traded before the live stream', async () => {
  const loadHole = vi.fn(async function* () {
    // no trades
  });
  const storage = openStorage(':memory:');
  const feed = new Feed({ storage, market, exchange: { ...exchange, loadHole } });
  feed.isConnected = true;
  send(feed, burstAt(0.99), all.length);
  await ready(storage, feed);
  expect(loadHole).toHaveBeenCalledTimes(1);
  expect(feed.status()).toMatchObject({ error: null, gaps: [] });
});

it('saves nothing after it is closed', async () => {
  const storage = openStorage(':memory:');
  const feed = new Feed({ storage, market, exchange });
  send(feed, burstAt(0.99), all.length);
  expect(feed.status().loadingTs).not.toBeNull();
  feed.close();
  const dumped = dump(storage);
  for (let i = 0; i < 100; i++) await setImmediate(); // loading goes on between turns, as long as it is not stopped
  expect(dump(storage)).toEqual(dumped);
  expect(feed.status()).toMatchObject({ loadingTs: null, error: null });
});

it('lets timers and live trades in while history is loaded, ranked and settled', async () => {
  const storage = openStorage(':memory:');
  const feed = new Feed({ storage, market, exchange });
  // Ranking pauses after every 10 000 series: a fifth of the trades without ranks takes several pauses.
  const from = burstAt(0.8);
  send(feed, from, all.length - 100);
  /** What the feed was doing each time a timer ran. */
  const seen = new Set<string>();
  let next = all.length - 100;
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
      if (next < all.length) feed.push(all[next++]!, true);
    }, 0);
  });
  expect([...seen]).toEqual(['loading', 'ranking', 'settling']);
  await idle(feed);
  expect(storage.segments.list(0)).toMatchObject([{ firstId: 1000, lastId: all[next - 1]!.id }]);
});

it('loads nothing before the first trade', () => {
  const feed = new Feed({ storage: openStorage(':memory:'), market, exchange });
  expect(feed.flush()).toEqual([]);
  expect(feed.status()).toMatchObject({
    lastTs: null,
    price: null,
    loadingTs: null,
    gaps: [{ fromTs: 0, toTs: CLOCK_START }],
  });
});

it(
  'keeps all volume when saving fails just before ranking starts',
  { timeout: 60_000 },
  async () => {
    const storage = openStorage(':memory:');
    const feed = new Feed({ storage, market, exchange });
    const [a, b] = [0.97, 0.98].map(burstAt) as [number, number];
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
    resume(feed, b + 10, all.length);
    await ready(storage, feed);
    expect(dump(storage)).toEqual(dump(onePass()));
  },
);

it(
  'fills the holes it can and ranks again 24 h after one it cannot fill',
  { timeout: 60_000 },
  async () => {
    const storage = openStorage(':memory:');
    const asked: number[] = [];
    const loadHole: Exchange['loadHole'] = (instrument, hole) => {
      asked.push(Number(hole.before.id) - 1000);
      if (!hole.after) throw new Error('no archive');
      return exchange.loadHole(instrument, hole);
    };
    const feed = new Feed({ storage, market, exchange: { ...exchange, loadHole } });
    feed.isConnected = true;
    const [a, b, c, d] = [0.8, 0.85, 0.86, 0.87].map(burstAt) as [number, number, number, number];
    send(feed, a, b);
    send(feed, c, d);
    await idle(feed);
    expect(storage.segments.list(0)).toHaveLength(1);
    expect(asked).toEqual([a, c]);
    expect(feed.status().error).toBe('Cannot load history: no archive');
    expect(storage.series.since(0, 0).every((row) => row.sizeRank === null)).toBe(true);

    resume(feed, d, burstAt(0.96)); // more than 24 h after a
    await rankedAfter(storage, feed, 1800_000);
    // The hole is permanent now: it stays visible, and nobody asks for it again.
    expect(feed.status().error).toBeNull();
    expect(feed.status().gaps).toEqual([{ fromTs: 0, toTs: all[a]!.ts }]);
    expect(storage.segments.list(0)).toMatchObject([{ fromTs: all[a]!.ts }]);
    const count = asked.length;
    clock.passedMs += 9 * 3600_000;
    resume(feed, burstAt(0.96), all.length);
    await idle(feed);
    expect(asked).toHaveLength(count);
    const coveredTs = all[a]!.ts + DAY;
    const series = storage.series.since(0, 0);
    const isRanked = (row: (typeof series)[number]) => row.sizeRank !== null;
    expect(series.filter((row) => row.knownTs < coveredTs).some(isRanked)).toBe(false);
    expect(series.filter((row) => row.knownTs > coveredTs + 10_000).every(isRanked)).toBe(true);
    expect(series.some((row) => row.label)).toBe(true);
  },
);

/** Pairs of trades with pauses longer than the time in which a series is settled. */
const quiet: Trade[] = [];
for (let ts = 8 * DAY, i = 0; i < 400; i++) {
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
const ofQuiet: Exchange = {
  ...exchange,
  async *loadHole(_, { after, before }) {
    yield quiet.slice(after ? Number(after.id) - 999 : 0, Number(before.id) - 1000);
  },
};
const aftermathOf = (storage: Storage) =>
  storage.series.since(0, 0).map((row) => [row.knownTs, row.side, row.ret10]);

it('learns what happened after series of a quiet ticker', async () => {
  const storage = openStorage(':memory:');
  const feed = new Feed({ storage, market, exchange: ofQuiet });
  send(feed, 0, 10, quiet);
  await ready(storage, feed);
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
  const storage = openStorage(':memory:');
  const loadHole: Exchange['loadHole'] = (instrument, hole) => {
    if (!isAvailable && ++refused) throw new Error('no connection');
    return exchange.loadHole(instrument, hole);
  };
  const feed = new Feed({ storage, market, exchange: { ...exchange, loadHole } });
  const [a, b] = [0.96, 0.97].map(burstAt) as [number, number];
  const c = all.findIndex((trade) => trade.ts > all[b]!.ts + 120_000);
  send(feed, a, b);
  await ready(storage, feed);
  isAvailable = false;
  send(feed, c, all.length);
  // A short hole is not shown as an error, but it is logged when the attempt ends.
  await idle(feed);
  expect(console.error).toHaveBeenCalledWith(
    'Binance usdm BTCUSDT',
    'Cannot load history',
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
  const start = 8 * DAY + 5000;
  const trades = [101, 102, 99, 103, 102].map((price, i) => ({
    id: 1000 + i,
    ts: start + i * 100,
    price,
    qty: 1,
    side: 1 as const,
  }));
  const storage = openStorage(':memory:');
  const loadHole: Exchange['loadHole'] = async function* (_, { after, before }) {
    yield trades.slice(after ? Number(after.id) - 999 : 0, Number(before.id) - 1000);
  };
  const feed = new Feed({ storage, market, exchange: { ...exchange, loadHole } });
  feed.push(trades[2]!, false);
  feed.flush();
  feed.push(trades[4]!, false);
  feed.flush();
  await ready(storage, feed);
  expect(storage.bars.range(0, 0, start + 1000)).toEqual([
    { ts: start, open: 101, high: 103, low: 99, close: 102 },
  ]);
  expect(
    storage.bars.volumes(0, 0, start + 60_000, 1).reduce((sum, row) => sum + row.trades, 0),
  ).toBe(5);
});

it('saves the second shared with live trades once, even when loading is slow', async () => {
  const start = 8 * DAY + 5000;
  const trades = [101, 102, 99, 103].map((price, i) => ({
    id: 1000 + i,
    ts: start + i * 100,
    price,
    qty: 1,
    side: 1 as const,
  }));
  let now = CLOCK_START;
  vi.spyOn(Date, 'now').mockImplementation(() => {
    now += 2000; // every batch is due for saving
    return now;
  });
  const storage = openStorage(':memory:');
  const loadHole: Exchange['loadHole'] = async function* () {
    for (const trade of trades.slice(0, 3)) yield [trade];
  };
  const feed = new Feed({ storage, market, exchange: { ...exchange, loadHole } });
  feed.push(trades[3]!, false);
  feed.flush();
  await ready(storage, feed);
  expect(storage.bars.range(0, 0, start + 1000)).toEqual([
    { ts: start, open: 101, high: 103, low: 99, close: 103 },
  ]);
});

it('shows the part of a hole loaded so far in its status, before the hole is done', async () => {
  const start = 8 * DAY;
  const trades = Array.from({ length: 4 }, (_, i) => ({
    id: 1000 + i,
    ts: start + i * 60_000,
    price: 100,
    qty: 1,
    side: 1 as const,
  }));
  const storage = openStorage(':memory:');
  const seen: number[] = [];
  const feed = new Feed({
    storage,
    market,
    exchange: {
      ...exchange,
      async *loadHole() {
        for (const trade of trades.slice(0, 3)) {
          yield [trade];
          clock.passedMs += 2000; // the next batch is due for saving
          seen.push(feed.status().gaps.at(-1)!.fromTs);
        }
      },
    },
  });
  feed.isConnected = true;
  feed.push(trades[3]!, false);
  feed.flush();
  await ready(storage, feed);
  // The first batch is kept back; from the second on each is saved, and the gap starts after it.
  expect(seen).toEqual([0, trades[1]!.ts, trades[2]!.ts]);
  expect(feed.status().gaps).toEqual([]);
});

it('gives the same ranks when the first attempts to load fail', { timeout: 60_000 }, async () => {
  let attempts = 0;
  const loadHole: Exchange['loadHole'] = (instrument, hole) => {
    if (++attempts <= 2) throw new Error('no connection');
    return exchange.loadHole(instrument, hole);
  };
  const storage = openStorage(':memory:');
  const feed = new Feed({ storage, market, exchange: { ...exchange, loadHole } });
  feed.isConnected = true; // failures without a connection are not counted
  const a = burstAt(0.95);
  send(feed, a, all.length);
  const tryAfter = async (sec: number) => {
    clock.passedMs = sec * 1000;
    await idle(feed);
    return attempts;
  };
  await idle(feed);
  expect(attempts).toBe(1);
  expect(storage.series.since(0, 0).every((row) => row.sizeRank === null)).toBe(true);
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
