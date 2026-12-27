import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { DAY, HOUR, type Trade } from '@tapelog/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HistoryLimit } from '../HistoryLimit.ts';
import type { Hole } from '../types.ts';
import { archiveFolder } from '../node/index.ts';
import { BybitExchange } from './BybitExchange.ts';
import { readFixture, readText } from './fixtures/readFixture.ts';
import type { RawRestTrade } from './trades.ts';

const BTC = { symbol: 'BTCUSDT', contractSize: null };
/** 2026-12-20, the day of the archive fixture. */
const DAY_TS = 1797724800000;
const NEXT_TS = DAY_TS + DAY;
const ARCHIVE = 'https://public.bybit.com/trading/BTCUSDT/BTCUSDT';
const HEADER = readText('archive-2026-12-20.head.csv').split('\n')[0]!;
/** The first trades of the day, from its archive. */
const head = readText('archive-2026-12-20.head.csv').trim().split('\n').slice(1);
const headIds = head.map((row) => row.split(',')[6]!);

/** An archive row of a trade at ts ms, with a 4th decimal that truncating drops. */
const row = (id: string, ts: number) =>
  `${Math.floor(ts / 1000)}.${String(ts % 1000).padStart(3, '0')}7,BTCUSDT,Buy,0.001,45000.00,ZeroPlusTick,${id},4.5e+09,0.001,45,0`;
/** A REST trade, as Bybit lists it. */
const restTrade = (id: string, ts: number): RawRestTrade => ({
  execId: id,
  time: String(ts),
  side: 'Sell',
  size: '0.002',
  price: '45000.10',
});

/** The last trades of 2026-12-20, two of them in its last ms. */
const late = [
  row('late-1', NEXT_TS - 500),
  row('late-2', NEXT_TS - 1),
  row('late-3', NEXT_TS - 1).replace('9997', '9996'),
];
/** The trades of 2026-12-21 for its archive. */
const nextDay = [
  row('next-1', NEXT_TS),
  row('next-2', NEXT_TS + HOUR),
  row('next-3', NEXT_TS + 2 * HOUR),
];

let dir: string;
/** Archive bodies by day, the latest trades newest first, and the launch of the ticker. */
let archives: Record<string, string[]>;
let latest: RawRestTrade[];
let launchTime: number;
let requests: string[];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tapelog-bybit-'));
  archives = { '2026-12-20': [...head, ...late], '2026-12-21': nextDay };
  launchTime = 1584230400000;
  requests = [];
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      requests.push(url);
      const day = /BTCUSDT(\d{4}-\d\d-\d\d)\.csv\.gz$/.exec(url)?.[1];
      if (day !== undefined) {
        const rows = archives[day];
        return rows
          ? new Response(gzipSync([HEADER, ...rows, ''].join('\n')))
          : new Response('', { status: 404 });
      }
      const result = url.includes('/recent-trade?')
        ? { list: latest }
        : { list: [{ symbol: 'BTCUSDT', launchTime: String(launchTime) }], nextPageCursor: '' };
      return Response.json({ retCode: 0, retMsg: 'OK', result });
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});

const load = async (hole: Hole, exchange = new BybitExchange(archiveFolder(dir))) => {
  const ids: Trade['id'][] = [];
  for await (const batch of exchange.loadHole(BTC, hole))
    ids.push(...batch.map((trade) => trade.id));
  return ids;
};
const archiveRequests = () => requests.filter((url) => url.startsWith(ARCHIVE));

it('fills a hole that the latest trades reach from REST alone', async () => {
  const rest = readFixture<{ result: { list: RawRestTrade[] } }>('recent-trade-BTCUSDT.json').result
    .list;
  latest = rest;
  vi.setSystemTime(1797843447700);
  const point = (i: number) => ({ id: rest[i]!.execId, ts: Number(rest[i]!.time) });
  // Both ends share their millisecond with other trades, so they are found by id.
  const ids = await load({ after: point(12), fromTs: 0, before: point(5) });
  expect(ids).toEqual(
    rest
      .slice(6, 12)
      .map((trade) => trade.execId)
      .reverse(),
  );
  expect(archiveRequests()).toEqual([]);
});

it('fills a hole across midnight from the archive of the closed day, then REST', async () => {
  // Today is 2026-12-21. REST reaches back into the last ms of the day before.
  vi.setSystemTime(NEXT_TS + 30_000);
  latest = [
    restTrade('today-2', NEXT_TS + 9),
    restTrade('today-1', NEXT_TS),
    restTrade('late-3', NEXT_TS - 1),
  ];
  const after = { id: headIds[3]!, ts: 1797724800446 };
  const ids = await load({ after, fromTs: 0, before: { id: 'today-2', ts: NEXT_TS + 9 } });
  expect(ids).toEqual([...headIds.slice(4), 'late-1', 'late-2', 'late-3', 'today-1']);
  expect(archiveRequests()).toEqual([`${ARCHIVE}2026-12-20.csv.gz`]);
});

it('loads the days before yesterday, then fails at once for the part of today that REST does not reach', async () => {
  // Today is 2026-12-22.
  const todayTs = NEXT_TS + DAY;
  vi.setSystemTime(todayTs + 12 * HOUR);
  latest = [
    restTrade('b', todayTs + 12 * HOUR - 1000),
    restTrade('a', todayTs + 12 * HOUR - 20_000),
  ];
  const before = { id: 'b', ts: todayTs + 12 * HOUR - 1000 };
  const error =
    'Bybit has trades of today only since 2026-12-22T11:59:40.000Z, and no archive of today yet';
  const exchange = new BybitExchange(archiveFolder(dir));
  const loaded: Trade['id'][] = [];
  const loading = async () => {
    const hole = { after: { id: headIds[3]!, ts: 1797724800446 }, fromTs: 0, before };
    for await (const batch of exchange.loadHole(BTC, hole))
      loaded.push(...batch.map((trade) => trade.id));
  };
  // The service keeps what was loaded before the error.
  await expect(loading()).rejects.toThrow(error);
  expect(loaded).toEqual([
    ...headIds.slice(4),
    'late-1',
    'late-2',
    'late-3',
    'next-1',
    'next-2',
    'next-3',
  ]);
  expect(archiveRequests()).toEqual([`${ARCHIVE}2026-12-20.csv.gz`, `${ARCHIVE}2026-12-21.csv.gz`]);
  // A hole that starts yesterday or today fails without reading an archive.
  rmSync(dir, { recursive: true });
  for (const after of [
    { id: 'next-2', ts: NEXT_TS + HOUR },
    { id: 'x', ts: todayTs + HOUR },
  ]) {
    await expect(load({ after, fromTs: 0, before }, exchange)).rejects.toThrow(error);
  }
  expect(archiveRequests()).toHaveLength(2);
});

it('fails when the archive of a closed day is not published yet', async () => {
  vi.setSystemTime(NEXT_TS + DAY + 30 * 60_000);
  delete archives['2026-12-21'];
  latest = [restTrade('b', NEXT_TS + DAY + 60_000), restTrade('a', NEXT_TS + DAY - 5)];
  const hole = {
    after: { id: 'late-2', ts: NEXT_TS - 1 },
    fromTs: 0,
    before: { id: 'b', ts: NEXT_TS + DAY + 60_000 },
  };
  await expect(load(hole)).rejects.toThrow(
    'Bybit has not published the archive of BTCUSDT for 2026-12-21 yet',
  );
});

/** The error of loading the hole. */
const failure = (hole: Hole) =>
  load(hole).then(
    () => undefined,
    (error: unknown) => error,
  );

it('gives one limit for a day without its archive, whatever the latest trades are, until 3 h after the day', async () => {
  delete archives['2026-12-21'];
  const hole = {
    after: { id: 'x', ts: NEXT_TS + HOUR },
    fromTs: 0,
    before: { id: 'b', ts: NEXT_TS + 5 * HOUR },
  };
  // 2026-12-22 01:10 UTC, by the publication time in docs/exchanges.md.
  const limit = {
    limit: 'no archive of 2026-12-21 yet, it appears about 2026-12-22 01:10 UTC',
    availableTs: Date.UTC(2026, 11, 22, 1, 10),
  };
  const messages = [];
  // Twice on the day itself, then after its end.
  for (const hours of [6, 7, 24.5, 26.9]) {
    vi.setSystemTime(NEXT_TS + hours * HOUR);
    latest = [restTrade('later', NEXT_TS + hours * HOUR - 1000)];
    const error = await failure(hole);
    expect(error).toBeInstanceOf(HistoryLimit);
    expect(error).toMatchObject(limit);
    messages.push((error as Error).message);
  }
  expect(messages[0]).toContain('only since 2026-12-21T05:59:59.000Z');
  expect(messages[1]).toContain('only since 2026-12-21T06:59:59.000Z');

  vi.setSystemTime(NEXT_TS + 27 * HOUR);
  const refusal = await failure(hole);
  expect(refusal).toMatchObject({
    message: 'Bybit has not published the archive of BTCUSDT for 2026-12-21 yet',
  });
  expect(refusal).not.toBeInstanceOf(HistoryLimit);
});

it.each([
  ['is empty', []],
  ['ends before the hole does', [NEXT_TS + 5 * HOUR - 2000]],
])(
  'takes a list of the latest trades that %s for a wrong answer, not a limit',
  async (_, times) => {
    // REST can lag behind the stream, so the next attempt may get the trades.
    const before = { id: 'b', ts: NEXT_TS + 5 * HOUR };
    const hole = { after: { id: 'x', ts: before.ts - 10_000 }, fromTs: 0, before };
    vi.setSystemTime(before.ts + 1000);
    latest = times.map((ts) => restTrade('earlier', ts));
    const error = await failure(hole);
    expect(error).toMatchObject({
      message: 'Bybit gave a list of the latest trades that ends before the end of the hole',
    });
    expect(error).not.toBeInstanceOf(HistoryLimit);
  },
);

it('gives a limit when the latest trades reach the end of the hole but not its start', async () => {
  const before = { id: 'b', ts: NEXT_TS + 5 * HOUR };
  const hole = { after: { id: 'x', ts: before.ts - 10_000 }, fromTs: 0, before };
  vi.setSystemTime(before.ts + 1000);
  latest = [restTrade('b', before.ts), restTrade('a', before.ts - 5000)];
  expect(await failure(hole)).toBeInstanceOf(HistoryLimit);
});

it('fails on an archive that was cut short, and downloads it again at the next attempt', async () => {
  vi.setSystemTime(NEXT_TS + DAY + 12 * HOUR);
  latest = [restTrade('later', NEXT_TS + DAY + 12 * HOUR)];
  const hole = {
    after: { id: headIds[3]!, ts: 1797724800446 },
    fromTs: 0,
    before: { id: 'next-1', ts: NEXT_TS },
  };
  const serve = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch)
    .mockImplementationOnce(serve)
    .mockImplementationOnce(async (...request) => {
      const whole = await (await serve(...request)).arrayBuffer();
      return new Response(whole.slice(0, -20));
    });
  await expect(load(hole)).rejects.toThrow('unexpected end of file');
  expect(readdirSync(dir)).toEqual([]);
  expect(await load(hole)).toEqual([...headIds.slice(4), 'late-1', 'late-2', 'late-3']);
});

it('does not read a day again for a hole that starts at its last trade', async () => {
  vi.setSystemTime(NEXT_TS + DAY + 12 * HOUR);
  latest = [restTrade('later', NEXT_TS + DAY + 12 * HOUR)];
  const exchange = new BybitExchange(archiveFolder(dir));
  const first = {
    after: { id: headIds[3]!, ts: 1797724800446 },
    fromTs: 0,
    before: { id: 'next-2', ts: NEXT_TS + HOUR },
  };
  expect(await load(first, exchange)).toEqual([
    ...headIds.slice(4),
    'late-1',
    'late-2',
    'late-3',
    'next-1',
  ]);
  rmSync(join(dir, 'BTCUSDT2026-12-20.csv.gz'));

  const second = {
    after: { id: 'late-3', ts: NEXT_TS - 1 },
    fromTs: 0,
    before: { id: 'next-3', ts: NEXT_TS + 2 * HOUR },
  };
  expect(await load(second, exchange)).toEqual(['next-1', 'next-2']);
  expect(archiveRequests()).toEqual([`${ARCHIVE}2026-12-20.csv.gz`, `${ARCHIVE}2026-12-21.csv.gz`]);
  // Another trade of the day is not the last one, so the day is read.
  const third = { ...second, after: { id: 'late-2', ts: NEXT_TS - 1 } };
  expect(await load(third, exchange)).toEqual(['late-3', 'next-1', 'next-2']);
  expect(archiveRequests()).toHaveLength(3);
});

it('loads the history of a ticker from its launch', async () => {
  vi.setSystemTime(NEXT_TS + DAY + 12 * HOUR);
  latest = [restTrade('later', NEXT_TS + DAY + 12 * HOUR)];
  launchTime = DAY_TS + 500;
  // No archive exists before the launch, so a history from earlier starts at it.
  const hole = {
    after: undefined,
    fromTs: DAY_TS - 8 * DAY,
    before: { id: headIds[9]!, ts: 1797724801009 },
  };
  expect(await load(hole)).toEqual(headIds.slice(5, 9));
  expect(requests).toContain(
    'https://api.bybit.com/v5/market/instruments-info?category=linear&limit=1000&symbol=BTCUSDT',
  );
});

// Parts hold at least 20 000 trades (PART in ArchiveDays.ts), so three parts need 60 000 trades, read three times:
// about 1 s alone, but over the 5 s default while other suites use every core.
it(
  'reads a large day in parts that end where a millisecond does',
  { timeout: 20_000 },
  async () => {
    vi.setSystemTime(NEXT_TS + 30_000);
    // 60 000 trades, three in every ms, so the parts given to the cursor have to be cut where a ms ends.
    const ids = Array.from({ length: 60_000 }, (_, i) => `t${i}`);
    archives['2026-12-20'] = ids.map((id, i) => row(id, DAY_TS + Math.floor(i / 3)));
    latest = [restTrade('today', NEXT_TS + 5), restTrade(ids.at(-1)!, DAY_TS + 19_999)];
    const before = { id: 'today', ts: NEXT_TS + 5 };
    expect(await load({ after: { id: 't30001', ts: DAY_TS + 10_000 }, fromTs: 0, before })).toEqual(
      ids.slice(30_002),
    );
    // Without a trade before the hole, it starts at a time.
    const history = await load({ after: undefined, fromTs: DAY_TS + 6_667, before });
    expect(history).toEqual(ids.slice(20_001));
    expect(await load({ after: { id: 't19999', ts: DAY_TS + 6_666 }, fromTs: 0, before })).toEqual(
      ids.slice(20_000),
    );
  },
);
