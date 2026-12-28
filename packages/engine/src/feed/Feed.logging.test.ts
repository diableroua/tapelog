import { MINUTE } from '@tapelog/core';
import { HistoryLimit } from '@tapelog/exchanges';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { freezeClock, idle } from '../testing/clock.ts';
import {
  LIVE,
  NOW,
  afterBreak,
  all,
  exchange,
  passHours,
  push,
  recorded,
  start,
} from '../testing/failingFeed.ts';
import { market } from '../testing/market.ts';
import { Feed } from './Feed.ts';

/** What is logged and shown when filling a hole fails. */
vi.setConfig({ testTimeout: 60_000 });

beforeEach(() => {
  freezeClock(NOW);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

it('logs a repeated error of loading as one line after the first full log', async () => {
  const c = afterBreak(LIVE, 40 * MINUTE);
  let asked = 0;
  const feed = start(recorded(), async function* () {
    asked++;
    yield [];
    if (asked >= 5) {
      const code = asked === 7 ? 'ECONNRESET' : 'ENOTFOUND';
      throw new TypeError('fetch failed', {
        cause: Object.assign(new Error(`getaddrinfo ${code}`), { code }),
      });
    }
    throw new Error(asked === 3 ? 'socket hang up' : 'keeps no trade history');
  });
  const log = vi.mocked(console.error);
  push(feed, c, c + 100);
  while (asked < 8) {
    passHours(0.5);
    await idle(feed);
  }
  const logged = log.mock.calls.filter((args) =>
    String(args.slice(1).join(' ')).includes('Cannot fill a gap'),
  );
  expect(logged).toHaveLength(8);
  const isFull = [true, false, true, false, true, false, true, false];
  expect(logged.map((args) => args.at(-1) instanceof Error)).toEqual(isFull);
  expect(logged[1]).toEqual(['Binance usdm BTCUSDT', 'Cannot fill a gap: keeps no trade history']);
  // The same error with another cause is new: logged in full.
  expect(logged[5]).toEqual([
    'Binance usdm BTCUSDT',
    'Cannot fill a gap: fetch failed (ENOTFOUND)',
  ]);
  expect((logged[6]!.at(-1) as Error).cause).toMatchObject({ code: 'ECONNRESET' });
  expect(logged[7]).toEqual([
    'Binance usdm BTCUSDT',
    'Cannot fill a gap: fetch failed (ENOTFOUND)',
  ]);
});

/** What was logged about holes: the text of every call and whether it had an error, so a stack. */
const loadingLog = () =>
  vi
    .mocked(console.error)
    .mock.calls.filter((args) => /Cannot fill a gap|A gap of/.test(args.join(' ')))
    .map((args) => [args.slice(0, 2).join(' '), args.some((arg) => arg instanceof Error)]);

it('logs a limit of the exchange without a stack, after a failure of the same hole that keeps its own', async () => {
  const c = afterBreak(LIVE, 40 * MINUTE);
  let asked = 0;
  const feed = start(recorded(), async function* () {
    yield [];
    if (++asked === 1) throw new Error('socket hang up');
    throw new HistoryLimit('trades only since 12:00', { limit: 'no older trades' });
  });
  push(feed, c, c + 100);
  await idle(feed);
  expect(feed.status().error).toBe('Cannot fill a gap: socket hang up');
  passHours(0.5);
  await idle(feed);
  expect(feed.status().error).toBeNull();
  expect(asked).toBe(2);
  expect(loadingLog()).toEqual([
    ['Binance usdm BTCUSDT Cannot fill a gap', true],
    ['Binance usdm BTCUSDT A gap of 40 min stays: no older trades', false],
  ]);
});

it('logs a failure of one hole in full beside the limit of another', async () => {
  const c = afterBreak(LIVE, 40 * MINUTE);
  const e = afterBreak(c + 100, 20 * MINUTE);
  const feed = start(recorded(), async function* (_, hole) {
    yield [];
    if (hole.before.id === all[c]!.id)
      throw new HistoryLimit('no archive', { limit: 'no older trades' });
    throw new Error('socket hang up');
  });
  push(feed, c, c + 100);
  push(feed, e, e + 100);
  await idle(feed);
  expect(loadingLog()).toEqual([
    ['Binance usdm BTCUSDT A gap of 40 min stays: no older trades', false],
    ['Binance usdm BTCUSDT Cannot fill a gap', true],
  ]);
  expect(feed.status().error).toBe('Cannot fill a gap: socket hang up');
});

it('names the unit of a converted ticker in the log', async () => {
  const c = afterBreak(LIVE, 40 * MINUTE);
  const loadHole = async function* () {
    yield [];
    throw new Error('socket hang up');
  };
  const options = { market: { ...market, scale: 1000 }, exchange: { ...exchange, loadHole } };
  const feed = new Feed({ storage: recorded(), ...options });
  feed.isConnected = true;
  push(feed, c, c + 1);
  await idle(feed);
  const names = vi.mocked(console.error).mock.calls.map(([name]) => String(name));
  expect(new Set(names)).toEqual(new Set(['Binance usdm BTCUSDT ×1000']));
});
