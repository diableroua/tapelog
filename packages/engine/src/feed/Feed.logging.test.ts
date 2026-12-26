import { DAY } from '@tapelog/core';
import { HistoryLimit } from '@tapelog/exchanges';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { freezeClock, idle } from '../testing/clock.ts';
import { all, at, exchange, passHours, push, start } from '../testing/failingFeed.ts';
import { openMemory } from '../testing/openMemory.ts';

/** What is logged and shown when loading history fails. */
vi.setConfig({ testTimeout: 60_000 });

beforeEach(() => {
  freezeClock();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

it('logs a repeated error of loading as one line after the first full log', async () => {
  const storage = openMemory();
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
  const storage = openMemory();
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
    const feed = start(openMemory(), async function* (instrument, hole) {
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
  const feed = start(openMemory(), async function* (instrument, hole) {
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
