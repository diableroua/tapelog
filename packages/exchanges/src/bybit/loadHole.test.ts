import type { Trade } from '@tapelog/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HistoryLimit } from '../HistoryLimit.ts';
import type { Hole } from '../types.ts';
import { BybitExchange } from './BybitExchange.ts';
import { readFixture } from './fixtures/readFixture.ts';
import type { RawRestTrade } from './trades.ts';

const BTC = { symbol: 'BTCUSDT', contractSize: null };
/** 5 min after midnight. */
const END_TS = Date.parse('2026-12-21T00:05:00Z');

/** A REST trade, as Bybit lists it. */
const restTrade = (id: string, ts: number): RawRestTrade => ({
  execId: id,
  time: String(ts),
  side: 'Sell',
  size: '0.002',
  price: '45000.10',
});

/** The latest trades, newest first. */
let latest: RawRestTrade[];
let requests: string[];

beforeEach(() => {
  requests = [];
  vi.useFakeTimers({ toFake: ['Date'], now: END_TS + 1000 });
  vi.stubGlobal('fetch', async (url: string) => {
    requests.push(url);
    if (!url.includes('/recent-trade?')) return new Response(null, { status: 404 });
    return Response.json({ retCode: 0, retMsg: 'OK', result: { list: latest } });
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Loads the hole until its end or an error, and gives the ids that came. */
const load = async (hole: Hole) => {
  const ids: Trade['id'][] = [];
  let error: unknown;
  try {
    for await (const batch of new BybitExchange().loadHole(BTC, hole))
      ids.push(...batch.map((trade) => trade.id));
  } catch (reason) {
    error = reason;
  }
  return { ids, error };
};
const failure = async (hole: Hole) => (await load(hole)).error;
const RECENT =
  'https://api.bybit.com/v5/market/recent-trade?category=linear&symbol=BTCUSDT&limit=1000';

it('fills a hole that the latest 1000 trades reach', async () => {
  latest = readFixture<{ result: { list: RawRestTrade[] } }>('recent-trade-BTCUSDT.json').result
    .list;
  const point = (i: number) => ({ id: latest[i]!.execId, ts: Number(latest[i]!.time) });
  // Both ends share their millisecond with other trades, so they are found by id.
  expect(await load({ after: point(12), before: point(5) })).toEqual({
    ids: latest
      .slice(6, 12)
      .map((trade) => trade.execId)
      .reverse(),
    error: undefined,
  });
  expect(requests).toEqual([RECENT]);
  // No batch at all when nothing was traded between the ends.
  const empty = new BybitExchange().loadHole(BTC, { after: point(6), before: point(5) });
  expect(await Array.fromAsync(empty)).toEqual([]);
});

it('throws a `HistoryLimit` for one they do not reach, and yields nothing before it', async () => {
  // The hole began 15 min ago, on the day before, whose archive is not asked for.
  latest = [restTrade('b', END_TS), restTrade('a', END_TS - 60_000)];
  const hole = { after: { id: 'x', ts: END_TS - 15 * 60_000 }, before: { id: 'b', ts: END_TS } };
  const { ids, error } = await load(hole);
  expect(error).toBeInstanceOf(HistoryLimit);
  expect(error).toMatchObject({ limit: 'only its latest 1000 trades are offered' });
  expect(ids).toEqual([]);
  expect(requests).toEqual([RECENT]);
});

it.each([
  ['is empty', []],
  ['ends before the hole does', [END_TS - 2000]],
])(
  'takes a list of the latest trades that %s for a wrong answer, not a limit',
  async (_, times) => {
    // REST can lag behind the stream, so the next attempt may get the trades.
    const before = { id: 'b', ts: END_TS };
    const hole = { after: { id: 'x', ts: before.ts - 10_000 }, before };
    latest = times.map((ts) => restTrade('earlier', ts));
    const error = await failure(hole);
    expect(error).toMatchObject({
      message: 'Bybit gave a list of the latest trades that ends before the end of the hole',
    });
    expect(error).not.toBeInstanceOf(HistoryLimit);
  },
);

it('gives a limit when the latest trades reach the end of the hole but not its start', async () => {
  const before = { id: 'b', ts: END_TS };
  const hole = { after: { id: 'x', ts: before.ts - 10_000 }, before };
  latest = [restTrade('b', before.ts), restTrade('a', before.ts - 5000)];
  expect(await failure(hole)).toBeInstanceOf(HistoryLimit);
});

it('takes a list that reaches back past the start of the hole without its trade for a wrong answer', async () => {
  const hole = { after: { id: 'x', ts: END_TS - 10_000 }, before: { id: 'b', ts: END_TS } };
  latest = [restTrade('b', END_TS), restTrade('a', END_TS - 5000), restTrade('o', END_TS - 10_001)];
  const { ids, error } = await load(hole);
  expect(error).toMatchObject({ message: 'Bybit has no trade x before the hole' });
  expect(error).not.toBeInstanceOf(HistoryLimit);
  expect(ids).toEqual([]);
});
