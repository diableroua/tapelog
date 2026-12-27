import type { Interval, Market } from '@tapelog/contracts';
import { MINUTE, type Side } from '@tapelog/core';
import { expect, it, vi } from 'vitest';
import { Ingest } from '../feed/Ingest.ts';
import type { Storage } from '../storage/index.ts';
import { market as template } from '../testing/market.ts';
import { openMemory } from '../testing/openMemory.ts';
import { storeAll } from '../testing/storeAll.ts';
import { makeTrades } from '../testing/trades.ts';
import { BarCache } from './BarCache.ts';
import { levelRows } from './levelRows.ts';
import { levelColumn, levelsView } from './levelsView.ts';

/** Storing a day of trades takes seconds when all test files run at once. */
vi.setConfig({ testTimeout: 30_000 });

const marketWithId = (id: number): Market => ({ ...template, id, symbol: `M${id}` });
const query = { fromTs: 0, toTs: 60_000, step: 10, xBps: 20, horizonMs: 60_000 };

/** What LevelReader gives, without workers. Markets were connected since their last trade unless `offline` says not. */
function viewOf(
  storage: Storage,
  markets: Market[],
  levelQuery = query,
  offline = new Map<number, Interval[]>(),
  nowTs = Date.now(),
) {
  const cache = new BarCache(storage);
  const reference = markets[0]!.id;
  const columns = markets.map((market, i) =>
    levelColumn(
      storage,
      cache,
      market,
      i ? reference : undefined,
      levelQuery,
      offline.get(market.id) ?? [],
      nowTs,
    ),
  );
  return levelsView(columns, levelQuery.step);
}

/** One trade per second from `startTs`, each with its price and size. */
function store(
  storage: Storage,
  id: number,
  side: Side,
  startTs: number,
  prices: number[],
  sizes: number[],
) {
  const ingest = new Ingest({ storage, market: marketWithId(id) });
  prices.forEach((price, i) =>
    ingest.push({ id: i + 1, ts: startTs + i * 1000, price, qty: sizes[i]!, side }),
  );
  ingest.commit(true);
}

/** The reference market, and market 1 priced 7.3 higher in the same seconds. */
function twoMarkets() {
  const storage = openMemory();
  // Levels 5000, 5001 and 5002 with 1, 2 and 3 coins
  store(storage, 0, 1, 0, [50_005, 50_015, 50_025], [1, 2, 3]);
  // Levels 5001, 5002 and 5003, aligned to 5000, 5001 and 5002, with 4, 1 and 1 coins
  store(storage, 1, -1, 0, [50_012.3, 50_022.3, 50_032.3], [4, 1, 1]);
  return storage;
}

it('sums aligned levels of all markets and tells which markets confirm them', () => {
  const view = viewOf(twoMarkets(), [marketWithId(0), marketWithId(1)]);
  expect(view.columns.map(({ market, shift, offset }) => [market, shift, offset])).toEqual([
    [0, 0, 0],
    [1, 1, expect.closeTo(7.3, 9)],
  ]);
  expect(view.columns[1]!.rows.map((row) => row.level)).toEqual([5003, 5002, 5001]);
  // The 80th percentile of three volumes is the largest one
  expect(view.summary).toEqual([
    {
      level: 5002,
      price: 50_020,
      buyUsd: 150_075,
      sellUsd: expect.closeTo(50_032.3, 6),
      confirmedBy: [0],
    },
    {
      level: 5001,
      price: 50_010,
      buyUsd: 100_030,
      sellUsd: expect.closeTo(50_022.3, 6),
      confirmedBy: [],
    },
    {
      level: 5000,
      price: 50_000,
      buyUsd: 50_005,
      sellUsd: expect.closeTo(200_049.2, 6),
      confirmedBy: [1],
    },
  ]);
});

it('keeps markets that cannot be aligned out of the summary', () => {
  const storage = twoMarkets();
  store(storage, 2, 1, 10_000, [50_005, 50_015], [1, 1]); // no common seconds
  store(storage, 3, 1, 0, [51_100, 51_110], [1, 1]); // 1095 above: more than 2% of price
  const markets = [0, 2, 3, 1].map(marketWithId);
  const view = viewOf(storage, markets);
  expect(view.columns.map(({ market, shift, offset }) => [market, shift, offset])).toEqual([
    [0, 0, 0],
    [2, null, null],
    [3, null, 1095],
    [1, 1, expect.closeTo(7.3, 9)],
  ]);
  expect(view.columns[1]!.rows.map((row) => row.level)).toEqual([5001, 5000]);
  expect(view.columns[2]!.rows.map((row) => row.level)).toEqual([5111, 5110]);
  expect(view.summary).toEqual(viewOf(twoMarkets(), [0, 1].map(marketWithId)).summary);
});

it('gives a single market its usual rows and a summary of them', () => {
  const trades = makeTrades(1);
  const storage = storeAll(trades);
  const day = { ...query, fromTs: trades[0]!.ts, toTs: trades.at(-1)!.ts + 60_000, step: 50 };
  const rows = levelRows(storage, new BarCache(storage), template, day);
  const view = viewOf(storage, [template], day);
  expect(view.columns).toEqual([
    {
      ...{ market: 0, shift: 0, offset: 0, rows, gaps: [], isIncomplete: false },
      ...{ dataFromTs: trades[0]!.ts, isRecorded: true },
    },
  ]);
  expect(view.summary.map(({ level, buyUsd, sellUsd }) => ({ level, buyUsd, sellUsd }))).toEqual(
    rows.map(({ level, buyUsd, sellUsd }) => ({ level, buyUsd, sellUsd })),
  );
  const volumes = rows.map((row) => row.buyUsd + row.sellUsd).sort((a, b) => b - a);
  const confirmed = view.summary.filter((row) => row.confirmedBy.length > 0);
  // At or above the 80th percentile: about the top fifth of the levels
  expect(confirmed.length).toBe(volumes.length - Math.ceil(0.8 * volumes.length) + 1);
  expect(confirmed.every((row) => row.buyUsd + row.sellUsd >= volumes[confirmed.length - 1]!)).toBe(
    true,
  );
});

it('tells the missing time of each column, so an incomplete summary can be shown as such', () => {
  const storage = twoMarkets(); // both stored from 0 to 2000 without a break
  store(storage, 1, -1, 10_000, [50_012.3, 50_022.3], [1, 1]); // a second segment after a hole
  store(storage, 2, 1, 5000, [50_005, 50_015], [1, 1]); // first recorded inside the period
  const view = viewOf(storage, [0, 1, 2, 3].map(marketWithId));
  // The time after the last trade of a connected market is not counted: it can be quiet.
  expect(view.columns.map((column) => column.gaps)).toEqual([
    [],
    [{ fromTs: 2000, toTs: 10_000 }],
    [], // not recorded before its first trade, which is no gap
    [], // nothing stored
  ]);
  expect(view.columns.map((column) => column.dataFromTs)).toEqual([0, 0, 5000, null]);
  expect(view.columns.map((column) => column.isRecorded)).toEqual([true, true, true, false]);
  expect(
    viewOf(storage, [1].map(marketWithId), { ...query, fromTs: 3000, toTs: 8000 }).columns[0]!.gaps,
  ).toEqual([{ fromTs: 3000, toTs: 8000 }]);
});

it('does not let a market with a gap over 5 min in the period confirm, but adds its volume', () => {
  const storage = twoMarkets();
  store(storage, 1, -1, 302_001, [50_012.3], [1]); // market 1 now has a hole from 2000 to 302 001
  const view = viewOf(storage, [0, 1].map(marketWithId), { ...query, toTs: 303_000 });
  expect(view.columns[1]).toMatchObject({
    gaps: [{ fromTs: 2000, toTs: 302_001 }],
    isIncomplete: true,
  });
  expect(view.summary.map(({ level, confirmedBy }) => [level, confirmedBy])).toEqual([
    [5002, [0]],
    [5001, []],
    [5000, []],
  ]);
  expect(view.summary.at(-1)!.sellUsd).toBeCloseTo(4 * 50_012.3 + 50_012.3, 6);
});

it('lists a gap of at most 5 min, but lets the market confirm', () => {
  const storage = twoMarkets();
  store(storage, 1, -1, 302_000, [50_012.3], [1]); // a hole of exactly 5 min
  const view = viewOf(storage, [0, 1].map(marketWithId), { ...query, toTs: 303_000 });
  expect(view.columns[1]).toMatchObject({
    gaps: [{ fromTs: 2000, toTs: 302_000 }],
    isIncomplete: false,
  });
  expect(view.summary.map(({ level, confirmedBy }) => [level, confirmedBy])).toEqual([
    [5002, [0]],
    [5001, []],
    [5000, [1]],
  ]);
});

it('counts the gaps of the period together', () => {
  const storage = twoMarkets();
  store(storage, 1, -1, 182_000, [50_012.3], [1]); // 3 min
  store(storage, 1, -1, 363_000, [50_012.3], [1]); // 3 min more
  const view = viewOf(storage, [0, 1].map(marketWithId), { ...query, toTs: 364_000 });
  expect(view.columns[1]!.gaps).toHaveLength(2);
  expect(view.columns[1]!.isIncomplete).toBe(true);
  // The second gap is cut by the end of the period: 3 min and 18 s in total
  const shorter = viewOf(storage, [0, 1].map(marketWithId), { ...query, toTs: 200_000 });
  expect(shorter.columns[1]!.gaps).toEqual([
    { fromTs: 2000, toTs: 182_000 },
    { fromTs: 182_000, toTs: 200_000 },
  ]);
  expect(shorter.columns[1]!.isIncomplete).toBe(false);
});

it('counts the time after the last trade as missing only while the market was not connected', () => {
  const storage = twoMarkets(); // both stored from 0 to 2000
  const markets = [0, 1].map(marketWithId);
  const long = { ...query, toTs: 400_000 };
  // Not connected since its last trade, as after a restart before the first trade.
  const view = viewOf(storage, markets, long, new Map([[1, [{ fromTs: 0, toTs: 400_000 }]]]));
  expect(view.columns.map(({ gaps, isIncomplete }) => [gaps, isIncomplete])).toEqual([
    [[], false],
    [[{ fromTs: 2000, toTs: 400_000 }], true],
  ]);
  // Its volume is still added, but it no longer confirms.
  expect(view.summary.flatMap((row) => row.confirmedBy)).toEqual([0]);
  expect(viewOf(storage, markets, long).summary.flatMap((row) => row.confirmedBy)).toEqual([0, 1]);
  // A quiet market that reconnected for 2 s has a short gap, and still confirms.
  const reconnected = viewOf(
    storage,
    markets,
    long,
    new Map([[1, [{ fromTs: 100_000, toTs: 102_000 }]]]),
  );
  expect(reconnected.columns[1]).toMatchObject({
    gaps: [{ fromTs: 100_000, toTs: 102_000 }],
    isIncomplete: false,
  });
  expect(reconnected.summary.flatMap((row) => row.confirmedBy)).toEqual([0, 1]);
});

it('ends the gaps of a period that reaches into the future now', () => {
  const storage = twoMarkets();
  const offline = new Map([[1, [{ fromTs: 0, toTs: 100_000 }]]]);
  const view = viewOf(
    storage,
    [0, 1, 2].map(marketWithId),
    { ...query, toTs: 400_000 },
    offline,
    100_000,
  );
  expect(view.columns.map((column) => column.gaps)).toEqual([
    [],
    [{ fromTs: 2000, toTs: 100_000 }],
    [], // nothing stored
  ]);
});

it.each([
  ['5 min', 300_000, false, [0, 1]],
  ['5 min and 1 ms', 300_001, true, [0]],
])(
  'counts data that begins %s after the period as missing volume',
  (_, startTs, isIncomplete, confirming) => {
    const storage = openMemory();
    store(storage, 0, 1, 0, Array(303).fill(50_005), Array(303).fill(1)); // a trade every second
    store(storage, 1, 1, startTs, [50_005, 50_005], [1, 1]);
    const view = viewOf(storage, [0, 1].map(marketWithId), { ...query, toTs: 303_000 });
    expect(view.columns[1]).toMatchObject({
      dataFromTs: startTs,
      gaps: [],
      isRecorded: true,
      isIncomplete,
    });
    expect(view.summary.map((row) => row.confirmedBy)).toEqual([confirming]);
  },
);

it.each([
  ['5 min', 300_000, false],
  ['5 min and 1 ms', 300_001, true],
])('adds the time before the data to the gaps: %s in total', (_, nextTs, isIncomplete) => {
  const storage = openMemory();
  store(storage, 0, 1, 180_000, [50_005], [1]); // 3 min not recorded, then a gap of 2 min or 1 ms more
  store(storage, 0, 1, nextTs, [50_005], [1]);
  const [column] = viewOf(storage, [marketWithId(0)], { ...query, toTs: 302_000 }).columns;
  expect(column).toMatchObject({ gaps: [{ fromTs: 180_000, toTs: nextTs }], isIncomplete });
});

it('tells a period without any recording from one without trades', () => {
  const storage = openMemory();
  store(storage, 0, 1, 2 * MINUTE, [50_005], [1]);
  store(storage, 0, 1, 5 * MINUTE, [50_005], [1]); // after a gap of 3 min
  const columnOf = (from: number, to: number, offline: Interval[] = []) => {
    const period = { ...query, fromTs: from * MINUTE, toTs: to * MINUTE };
    return viewOf(storage, [marketWithId(0)], period, new Map([[0, offline]])).columns[0]!;
  };
  // Before the data, and inside the gap
  expect(columnOf(0, 2)).toMatchObject({ isRecorded: false, gaps: [], rows: [] });
  expect(columnOf(3, 4)).toMatchObject({ isRecorded: false, rows: [] });
  // After the last trade: connected and quiet, or without a connection
  expect(columnOf(6, 7)).toMatchObject({ isRecorded: true, gaps: [], rows: [] });
  const offline = [{ fromTs: 5 * MINUTE, toTs: 9 * MINUTE }];
  expect(columnOf(6, 7, offline)).toMatchObject({ isRecorded: false, rows: [] });
  // A single trade between missing times was recorded.
  expect(columnOf(3, 7, offline)).toMatchObject({ isRecorded: true });
});
