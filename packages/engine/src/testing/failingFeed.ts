import { DAY, HOUR } from '@tapelog/core';
import type { Exchange } from '@tapelog/exchanges';
import { expect } from 'vitest';
import { Feed } from '../feed/Feed.ts';
import type { Storage } from '../storage/index.ts';
import { clock, idle } from './clock.ts';
import { market } from './market.ts';
import { copiesOf, storeAll } from './storeAll.ts';
import { makeTrades } from './trades.ts';

/** What the tests of the feed share: the trades, a database that holds the first of them, a feed over it and checks. */

export const all = makeTrades(2.3);
/** Index of the first trade of a burst after `ts`, so that no series is cut. */
const burstAfter = (ts: number) =>
  all.findIndex((t, i) => i > 0 && t.ts > ts && t.ts - all[i - 1]!.ts > 500);
export const at = (day: number) => burstAfter(day * DAY);
/** Index of the first trade of a burst after a break of a little more than `ms` that starts before trade `from`. */
export const afterBreak = (from: number, ms: number) => burstAfter(all[from - 1]!.ts + ms);

/** The trades before this one are stored before a test begins: a little over 24 h, so that later series have ranks. */
export const LIVE = at(1.05);
/** The reference stored in one pass ends before this trade. */
export const END = at(1.3);
/** Where the frozen clock starts: holes from LIVE on are tried for 15 h more. */
export const NOW = 34 * HOUR;

let copy: (() => Storage) | undefined;
/** A database of its own for each call, with the trades before LIVE stored, ranked and settled. */
export function recorded() {
  copy ??= copiesOf(all.slice(0, LIVE));
  return copy();
}

/** Gives every hole, in batches small enough that a hole of a few minutes takes several. */
export const exchange: Exchange = {
  name: 'Binance',
  type: 'usdm',
  listTickers: async () => [],
  openStream: () => () => {},
  async *loadHole(_, { after, before }) {
    const to = Number(before.id) - 1000;
    for (let i = Number(after!.id) - 999; i < to; i += 20) yield all.slice(i, Math.min(i + 20, to));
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
/** Trades that follow the last one without an interruption. */
export const resume = (feed: Feed, from: number, to: number) => {
  for (let i = from; i < to; i++) feed.push(all[i]!, true);
};
export const passHours = (hours: number) => {
  clock.passedMs += hours * 3600_000;
};

/** Attempts over 3.6 h: more than the 3 that series wait for. */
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

let stored: Storage | undefined;
/**
 * The trades before END stored in one pass: the tests only read it. Series known before the end of a shorter recording
 * are the same in it, as nothing is calculated from later trades. Nothing in it reads the clock.
 */
export function onePass() {
  stored ??= storeAll(all.slice(0, END));
  return stored;
}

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
  await idle(feed); // saves the trades pushed before: a new hole is tried at once
  while (asked().length < count) {
    expect(storage.ranks.firstUnrankedTs(0)).not.toBeNull();
    clock.passedMs += 10_000;
    await idle(feed);
  }
}
