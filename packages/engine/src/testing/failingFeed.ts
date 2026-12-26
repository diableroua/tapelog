import { DAY } from '@tapelog/core';
import type { Exchange } from '@tapelog/exchanges';
import { expect } from 'vitest';
import { Feed } from '../feed/Feed.ts';
import type { Storage } from '../storage/index.ts';
import { clock, idle } from './clock.ts';
import { market } from './market.ts';
import { storeAll } from './storeAll.ts';
import { makeTrades } from './trades.ts';

/** What the tests of the feed with failing loading and saving share: the trades, a feed over them and checks. */

export const all = makeTrades(9.8);
/** Index of the first trade of a burst, so that no series is cut. */
export const at = (day: number) =>
  all.findIndex((t, i) => t.ts > day * DAY && t.ts - all[i - 1]!.ts > 500);

export const exchange: Exchange = {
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

export function start(storage: Storage, loadHole = exchange.loadHole) {
  const feed = new Feed({ storage, market, exchange: { ...exchange, loadHole } });
  feed.isConnected = true;
  return feed;
}
/** The first trade comes after an interruption. */
export const push = (feed: Feed, from: number, to: number) => {
  for (let i = from; i < to; i++) feed.push(all[i]!, i > from);
};
export const passHours = (hours: number) => {
  clock.passedMs += hours * 3600_000;
};

/** Enough failed attempts to give up a hole. */
export async function keepTrying(feed: Feed) {
  for (let i = 0; i < 6; i++) {
    passHours(0.6);
    await idle(feed);
  }
}

export const countTrades = (storage: Storage) =>
  storage.bars.volumes(0, 0, 11 * DAY, 1).reduce((sum, row) => sum + row.trades, 0);
const ranked = (storage: Storage, from: number, to: number) =>
  storage.series
    .since(0, all[from]!.ts)
    .filter((row) => row.knownTs < all[to]!.ts && row.sizeRank !== null)
    .map((row) => `${row.knownTs}:${row.side}`);

let stored: Storage;
/**
 * All trades stored in one pass: the tests only read it. Series known before the end of a shorter recording are the
 * same in it, as nothing is calculated from later trades. Built before the tests, as it takes seconds, so that it
 * does not count against the limit of whichever test needs it first; nothing in it reads the clock.
 */
export const buildOnePass = () => {
  stored = storeAll(all);
};
export const onePass = () => stored;

/** The first series after a join is not recorded, which can shift a percentile a little. */
export function expectAlmostAll(storage: Storage, from: number, to: number) {
  const reference = ranked(onePass(), from, to);
  const actual = new Set(ranked(storage, from, to));
  expect(reference.length).toBeGreaterThan(100);
  expect(reference.filter((key) => !actual.has(key)).length).toBeLessThanOrEqual(
    reference.length * 0.02,
  );
}

/**
 * A feed whose loader gives nothing for the holes before the given trades until `canFill` is set, or with
 * `isPartial` gives a part of one and fails, or with `isJoinOnly` a trade of the second shared with the stored ones.
 */
export function withShortHoles(storage: Storage, ...before: number[]) {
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
export const isRanked = (storage: Storage, fromTs: number, toTs: number) => {
  const rows = storage.series.since(0, fromTs).filter((row) => row.knownTs < toTs);
  expect(rows.length).toBeGreaterThan(0);
  return rows.every((row) => row.sizeRank !== null);
};
/** Steps of 10 s until the hole has been asked for `count` times, checking that series wait meanwhile. */
export async function waitAttempts(
  storage: Storage,
  feed: Feed,
  asked: () => number[],
  count: number,
) {
  while (asked().length < count) {
    expect(storage.ranks.firstUnrankedTs(0)).not.toBeNull();
    clock.passedMs += 10_000;
    await idle(feed);
  }
}
