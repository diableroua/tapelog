import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { DAY, HOUR, MINUTE, isoDay } from '@tapelog/core';
import { BybitExchange } from '@tapelog/exchanges';
import { archiveFolder } from '@tapelog/exchanges/node';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openStorage } from '../storage/index.ts';
import { CLOCK_START, clock, freezeClock, idle } from '../testing/clock.ts';
import { market } from '../testing/market.ts';
import { Feed } from './Feed.ts';

/** What the log promises about a gap on Bybit, checked with the real connector over a fake server. */

/** Midnight of the current UTC day, 1970-01-11. */
const TODAY = CLOCK_START;
const bybit = { ...market, exchange: 'Bybit' };

interface Row {
  id: string;
  ts: number;
}
let dir: string;
/** Trades of the published archives by day, and the latest trades, both oldest first. */
let archives: Record<string, Row[]>;
let latest: Row[];
let launchTs: number;

const archiveText = (rows: Row[]) => [
  'timestamp,symbol',
  ...rows.map(({ id, ts }) => `${ts / 1000},BTCUSDT,Buy,0.001,45000.00,PlusTick,${id},1,1,1,0`),
];
const restTrade = ({ id, ts }: Row) => ({
  execId: id,
  time: String(ts),
  side: 'Buy',
  size: '0.001',
  price: '45000',
});
const trade = ({ id, ts }: Row) => ({ id, ts, price: 45_000, qty: 0.001, side: 1 as const });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tapelog-limits-'));
  freezeClock();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const day = /BTCUSDT(\d{4}-\d\d-\d\d)\.csv\.gz$/.exec(url)?.[1];
      if (day !== undefined) {
        const rows = archives[day];
        return rows
          ? new Response(gzipSync(archiveText(rows).join('\n')))
          : new Response('', { status: 404 });
      }
      const list = url.includes('/recent-trade?')
        ? latest.map(restTrade).reverse()
        : [{ symbol: 'BTCUSDT', launchTime: String(launchTs) }];
      return Response.json({ retCode: 0, retMsg: 'OK', result: { list, nextPageCursor: '' } });
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

/** The archive of tomorrow's 01:10 is the first to have all of a hole that ends at 00:30 today. */
const LINE =
  'Bybit usdm BTCUSDT History is incomplete: no archive of 1970-01-11 yet, it appears about 1970-01-12 01:10 UTC; ' +
  'the gap may stay, as it is tried only until 24 h after it are stored';
const logged = () => vi.mocked(console.error).mock.calls.map((args) => args.join(' '));

const beforeYesterday = [
  { id: 'a1', ts: TODAY - 2 * DAY + 2 * HOUR },
  { id: 'a2', ts: TODAY - DAY - 1000 },
];
const yesterday = [
  { id: 'y1', ts: TODAY - DAY + HOUR },
  { id: 'y2', ts: TODAY - 30 * MINUTE },
];
const early = { id: 't1', ts: TODAY + 5 * MINUTE };
const first = { id: 't2', ts: TODAY + 30 * MINUTE };

function start(storage = openStorage(':memory:')) {
  const feed = new Feed({
    storage,
    market: bybit,
    exchange: new BybitExchange(archiveFolder(dir)),
  });
  feed.isConnected = true;
  const spans = () => storage.segments.list(0).map(({ firstId, lastId }) => [firstId, lastId]);
  /** Moves the clock to a time of today and tries again. */
  const tryAt = async (ms: number) => {
    clock.passedMs = ms;
    await idle(feed);
  };
  return { storage, feed, spans, tryAt };
}

it('promises nothing for 01:10 when a hole from before yesterday ends today, and still loads each day in time', async () => {
  launchTs = TODAY - 2 * DAY + HOUR;
  archives = { [isoDay(TODAY - 2 * DAY)]: beforeYesterday };
  latest = [{ id: 't0', ts: first.ts - 20_000 }, first];
  const { feed, spans, tryAt } = start();
  feed.push(trade(first), false);
  await tryAt(30 * MINUTE);
  expect(spans()).toEqual([
    ['a1', 'a2'],
    ['t2', 't2'],
  ]);
  expect(logged()).toEqual([LINE]);

  // Yesterday's archive appears while the connector runs on: its part loads, the part in today is still missing.
  archives[isoDay(TODAY - DAY)] = yesterday;
  await tryAt(75 * MINUTE);
  expect(spans()).toEqual([
    ['a1', 'y2'],
    ['t2', 't2'],
  ]);
  const readsOfYesterday = () =>
    vi
      .mocked(fetch)
      .mock.calls.filter(([url]) => String(url).includes(`BTCUSDT${isoDay(TODAY - DAY)}`)).length;
  const reads = readsOfYesterday();

  // Its trades are stored, so later attempts do not read the large archive again.
  await tryAt(3 * HOUR);
  await tryAt(5 * HOUR);
  expect(readsOfYesterday()).toBe(reads);
  feed.close();
});

it.each([
  { reaches: false, verb: 'do not reach' },
  { reaches: true, verb: 'reach' },
])(
  'promises nothing for 01:10 when a hole from yesterday ends today and the latest trades $verb midnight',
  async ({ reaches }) => {
    launchTs = TODAY - DAY;
    archives = {};
    latest = reaches ? [yesterday[1]!, early, first] : [{ id: 't0', ts: first.ts - 20_000 }, first];
    const { feed, spans, tryAt } = start();
    feed.push(trade(first), false);
    await tryAt(30 * MINUTE);
    expect(spans()).toEqual([['t2', 't2']]);
    expect(logged()).toEqual([LINE]);

    // Whether the latest trades still reach midnight at 01:10 cannot be known: if they do, all of it is filled.
    archives[isoDay(TODAY - DAY)] = yesterday;
    await tryAt(75 * MINUTE);
    expect(spans()).toEqual([[reaches ? 'y1' : 't2', 't2']]);
    expect(logged()).toEqual([LINE]);
    feed.close();
  },
);

it('promises 01:10 for a hole that ended yesterday, and fills it then', async () => {
  launchTs = TODAY - DAY;
  archives = {};
  latest = [first];
  const { feed, spans, tryAt } = start();
  feed.push(trade(yesterday[1]!), false);
  await tryAt(30 * MINUTE);
  expect(logged()).toEqual([
    'Bybit usdm BTCUSDT History is incomplete: no archive of 1970-01-10 yet, it appears about 1970-01-11 01:10 UTC; ' +
      'the gap is filled then',
  ]);
  archives[isoDay(TODAY - DAY)] = yesterday;
  await tryAt(75 * MINUTE);
  expect(spans()).toEqual([['y1', 'y2']]);
  feed.close();
});
