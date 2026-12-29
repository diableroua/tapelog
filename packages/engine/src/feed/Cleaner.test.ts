import { DatabaseSync } from 'node:sqlite';
import { setImmediate } from 'node:timers/promises';
import { DAY, HOUR, MINUTE, type Trade } from '@tapelog/core';
import type { Exchange } from '@tapelog/exchanges';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openStorage, type Storage } from '../storage/index.ts';
import { MIGRATIONS } from '../storage/migrations.ts';
import { CLOCK_START, clock, freezeClock } from '../testing/clock.ts';
import { market } from '../testing/market.ts';
import { openMemory } from '../testing/openMemory.ts';
import { Cleaner } from './Cleaner.ts';
import { Feed } from './Feed.ts';
import { Ingest } from './Ingest.ts';

/** 7 days and 1 hour before the frozen clock, by hand: 10 days less that. */
const CUT = 2 * DAY + 23 * HOUR;

beforeEach(() => {
  freezeClock();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const tradeAt = (ts: number, price = 50_000): Trade => ({ id: ts, ts, price, qty: 1, side: 1 });

/** One segment with a trade at each of the times. */
function store(storage: Storage, id: number, times: number[]) {
  const ingest = new Ingest({ storage, market: { ...market, id } });
  for (const ts of times) ingest.push(tradeAt(ts));
  ingest.commit(true);
}
/** Prices for a mark made at `ts`: at its entry and after 5, 15 and 60 min. */
function storePrices(storage: Storage, id: number, ts: number) {
  const entry = ts + 1000;
  const ingest = new Ingest({ storage, market: { ...market, id } });
  ingest.push(tradeAt(entry, 50_000));
  ingest.push(tradeAt(entry + 5 * MINUTE, 50_500));
  ingest.push(tradeAt(entry + 15 * MINUTE, 49_500));
  ingest.push(tradeAt(entry + HOUR, 51_000));
  ingest.commit(true);
}
const addMark = (storage: Storage, id: number, ts: number) =>
  storage.marks.add({ market: id, ts, price: 50_000, direction: 1 });
/** A mark up with its prices, 8 days before the frozen clock. */
function storeMark(storage: Storage, id: number, ts = 2 * DAY) {
  storePrices(storage, id, ts);
  addMark(storage, id, ts);
}
/** By hand: 1% up, 1% down and 2% up from 50 000. */
const MARK_MOVES = [100, -100, 200].map((move) => expect.closeTo(move, 6) as number);
const keptMoves = (storage: Storage, id: number) => storage.marks.list(id)[0]!.moves;

/** A trade in each of the `count` hours before the cut, so as many portions, and one kept. */
const hoursBefore = (count: number) => [
  ...Array.from({ length: count }, (_, i) => CUT - (count - i) * HOUR),
  CUT + HOUR,
];
const countTrades = (storage: Storage, id: number, fromTs = 0) =>
  storage.bars.volumes(id, fromTs, 12 * DAY, 1).reduce((sum, row) => sum + row.trades, 0);

function setup() {
  const storage = openMemory();
  const cuts: number[] = [];
  const cleaner = new Cleaner({ storage, onCut: (id) => cuts.push(id) });
  return { storage, cuts, cleaner };
}

it('deletes what is older than 7 days and 1 hour, for recorded and stopped tickers', async () => {
  const { storage, cuts, cleaner } = setup();
  for (const id of [0, 1]) store(storage, id, [CUT - DAY, CUT - 1, CUT, CUT + DAY]);
  storage.markets.stop(1);
  await cleaner.run();
  for (const id of [0, 1]) {
    expect(storage.bars.range(id, 0, 12 * DAY).map(({ ts }) => ts)).toEqual([CUT, CUT + DAY]);
    expect(countTrades(storage, id)).toBe(2);
    expect(storage.series.between(id, 0, CUT)).toEqual([]);
    expect(storage.segments.list(id)).toMatchObject([{ fromTs: CUT, toTs: CUT + DAY }]);
  }
  expect(cuts).toEqual([0, 1]);
});

it('cleans at the start and then once an hour', async () => {
  const { storage, cuts, cleaner } = setup();
  store(storage, 0, [CUT - HOUR, CUT + DAY]);
  await cleaner.run();
  expect(cuts).toHaveLength(1);
  clock.passedMs += 59 * MINUTE;
  await cleaner.run();
  expect(cuts).toHaveLength(1);
  clock.passedMs += MINUTE;
  await cleaner.run();
  expect(cuts).toHaveLength(2);
  expect(storage.segments.list(0)[0]!.fromTs).toBe(CUT + HOUR);
});

it('goes on cleaning when the clock is set back by an hour or more', async () => {
  const { storage, cuts, cleaner } = setup();
  await cleaner.run();
  store(storage, 0, [CUT - DAY, CUT + DAY]);
  clock.passedMs = -59 * MINUTE;
  await cleaner.run();
  expect(cuts).toEqual([]);
  clock.passedMs = -HOUR;
  await cleaner.run();
  expect(cuts).toEqual([0]);
  expect(storage.segments.list(0)[0]!.fromTs).toBe(CUT - HOUR);
  // The next one is due an hour later by the new time.
  clock.passedMs = -MINUTE;
  await cleaner.run();
  expect(cuts).toEqual([0]);
  clock.passedMs = 0;
  await cleaner.run();
  expect(cuts).toEqual([0, 0]);
});

it('does not start a second cleaning while one goes on, however long it takes', async () => {
  const { storage, cuts, cleaner } = setup();
  store(storage, 0, hoursBefore(3));
  const cleaning = cleaner.run();
  clock.passedMs += 2 * HOUR;
  await cleaner.run();
  expect(cuts).toHaveLength(1);
  await cleaning;
  await cleaner.run();
  expect(cuts).toHaveLength(2);
});

it('lets live trades in between two portions', async () => {
  const { storage } = setup();
  store(storage, 0, hoursBefore(20));
  const exchange: Exchange = {
    name: 'Binance',
    listTickers: async () => [],
    openStream: () => () => {},
    async *loadHole() {
      // no trades
    },
  };
  const feed = new Feed({ storage, market, exchange });
  feed.isConnected = true;
  const cleaner = new Cleaner({ storage, onCut: () => feed.noteCut() });

  let isDone = false;
  const cleaning = cleaner.run().then(() => {
    isDone = true;
  });
  let pushed = 0;
  let savedBetween = 0;
  while (!isDone) {
    clock.passedMs += 100;
    feed.push(tradeAt(CLOCK_START + clock.passedMs), true);
    feed.flush();
    pushed += 1;
    if (storage.bars.firstTs(0)! < CUT) savedBetween += 1;
    await setImmediate();
  }
  await cleaning;
  expect(savedBetween).toBeGreaterThan(1);
  expect(countTrades(storage, 0, CUT)).toBe(pushed + 1); // and the kept one stored before
  expect(countTrades(storage, 0)).toBe(pushed + 1);
  feed.close();
});

it('goes on with the next ticker when one fails, and tries again an hour later', async () => {
  const { storage, cleaner } = setup();
  for (const id of [0, 1]) store(storage, id, hoursBefore(2));
  storage.markets.stop(0); // the name of a stopped one is known too
  const error = new Error('disk is full');
  const deleteRange = storage.bars.deleteRange.bind(storage.bars);
  const failing = vi.spyOn(storage.bars, 'deleteRange').mockImplementation((id, ...range) => {
    if (id === 0) throw error;
    deleteRange(id, ...range);
  });
  await cleaner.run();
  expect(vi.mocked(console.error).mock.calls).toEqual([
    ['Binance BTCUSDT', 'Cannot delete old data', error],
  ]);
  expect([0, 1].map((id) => countTrades(storage, id))).toEqual([3, 1]);

  failing.mockRestore();
  clock.passedMs += 59 * MINUTE;
  await cleaner.run();
  expect(countTrades(storage, 0)).toBe(3);
  clock.passedMs += MINUTE;
  await cleaner.run();
  expect(countTrades(storage, 0)).toBe(1);
  expect(console.error).toHaveBeenCalledTimes(1);
});

it('keeps the results of marks before it deletes their prices', async () => {
  const { storage, cleaner } = setup();
  storeMark(storage, 1);
  storage.markets.stop(1);
  await cleaner.run();
  expect(countTrades(storage, 1)).toBe(0);
  expect(keptMoves(storage, 1)).toEqual(MARK_MOVES);
});

it('keeps the mark of a stopped ticker with its result when its prices go', async () => {
  // What the upgrade to version 8 leaves behind: nothing is deleted at once, the prices age out.
  const { storage, cleaner } = setup();
  const id = storage.markets.add({ ...market, symbol: 'SOLUSDT' });
  storage.markets.stop(id);
  storeMark(storage, id, CUT - 2 * HOUR); // its last price is 1 h and 1 s later
  await cleaner.run();
  expect(countTrades(storage, id)).toBe(0);
  expect(storage.marks.list(id)).toMatchObject([{ ts: CUT - 2 * HOUR, moves: MARK_MOVES }]);
});

it.each(['spot', 'coinm'])(
  'keeps the mark of a %s ticker stopped by the upgrade with its result, and names it with its type when a cleaning fails',
  async (type) => {
    // The database of version 7 that recorded it, with a mark whose prices are 8 days old.
    const db = new DatabaseSync(':memory:');
    for (const migration of MIGRATIONS.slice(0, 7)) db.exec(migration);
    db.exec(`INSERT INTO markets (id, exchange, type, symbol, base, tickSize, baseStep, recorded)
        VALUES (2, 'Binance', '${type}', 'BTCUSDT', 'BTC', 0.1, 10, 1);
      INSERT INTO marks (id, market, ts, price, direction) VALUES (5, 2, ${2 * DAY}, 50000, 1);
      PRAGMA user_version = 7`);
    const storage = openStorage(db);
    storePrices(storage, 2, 2 * DAY);
    const cleaner = new Cleaner({ storage, onCut: () => {} });
    const error = new Error('disk is full');
    vi.spyOn(storage.bars, 'deleteRange').mockImplementationOnce(() => {
      throw error;
    });
    await cleaner.run();
    expect(vi.mocked(console.error).mock.calls).toEqual([
      [`Binance ${type} BTCUSDT`, 'Cannot delete old data', error],
    ]);
    expect(countTrades(storage, 2)).toBe(4);

    clock.passedMs += HOUR;
    await cleaner.run();
    expect(countTrades(storage, 2)).toBe(0);
    expect(storage.marks.list(2)).toEqual([
      { id: 5, market: 2, ts: 2 * DAY, price: 50_000, direction: 1, moves: MARK_MOVES },
    ]);
  },
);

it('deletes no prices of a ticker whose results cannot be kept, goes on with the next one and tries again an hour later', async () => {
  const { storage, cuts, cleaner } = setup();
  for (const id of [0, 1]) storeMark(storage, id);
  const error = new Error('disk is full');
  const failing = vi.spyOn(storage.marks, 'keep').mockImplementationOnce(() => {
    throw error;
  });
  await cleaner.run();
  expect(vi.mocked(console.error).mock.calls).toEqual([
    ['Binance BTCUSDT', 'Cannot delete old data', error],
  ]);
  expect(cuts).toEqual([1]);
  expect([0, 1].map((id) => countTrades(storage, id))).toEqual([4, 0]);
  expect([0, 1].map((id) => keptMoves(storage, id))).toEqual([null, MARK_MOVES]);

  failing.mockRestore();
  clock.passedMs += 59 * MINUTE;
  await cleaner.run();
  expect(countTrades(storage, 0)).toBe(4);
  expect(keptMoves(storage, 0)).toBeNull();
  clock.passedMs += MINUTE;
  await cleaner.run();
  expect(countTrades(storage, 0)).toBe(0);
  expect(keptMoves(storage, 0)).toEqual(MARK_MOVES);
  expect(console.error).toHaveBeenCalledTimes(1);
});

it('counts the age of a mark to the time at which the cleaning began', async () => {
  const { storage, cleaner } = setup();
  store(storage, 0, hoursBefore(3));
  storeMark(storage, 1, CLOCK_START - 26 * HOUR);
  addMark(storage, 2, CUT + HOUR); // no price: open until its prices may be deleted
  storage.markets.add({ ...market, symbol: 'SOLUSDT' });
  const cleaning = cleaner.run();
  clock.passedMs += 2 * HOUR; // while the first ticker is cleaned
  await cleaning;
  expect([1, 2].map((id) => keptMoves(storage, id))).toEqual([null, null]);
  await cleaner.run();
  expect([1, 2].map((id) => keptMoves(storage, id))).toEqual([MARK_MOVES, [null, null, null]]);
});

it('keeps an unknown move with the first cleaning that may delete its prices, before they go', async () => {
  const { storage, cleaner } = setup();
  const marks = [CUT, CUT + 1];
  marks.forEach((ts, id) => {
    store(storage, id, [CUT + 2000, CUT + 2000 + 5 * MINUTE]);
    addMark(storage, id, ts);
  });
  const moves = [0, null, null];
  await cleaner.run();
  expect([0, 1].map((id) => keptMoves(storage, id))).toEqual([moves, null]);
  expect([0, 1].map((id) => countTrades(storage, id))).toEqual([2, 2]);
  clock.passedMs += HOUR;
  await cleaner.run();
  expect([0, 1].map((id) => keptMoves(storage, id))).toEqual([moves, moves]);
  expect([0, 1].map((id) => countTrades(storage, id))).toEqual([0, 0]);
});

it('does not keep a result as unknown while the clock is ahead', async () => {
  const { storage, cleaner } = setup();
  const ts = CLOCK_START - 2 * HOUR;
  addMark(storage, 1, ts);
  clock.passedMs += 2 * DAY;
  await cleaner.run();
  expect(keptMoves(storage, 1)).toBeNull();
  clock.passedMs -= 2 * DAY;
  storePrices(storage, 1, ts);
  clock.passedMs += 25 * HOUR; // 27 h after the mark
  await cleaner.run();
  expect(keptMoves(storage, 1)).toEqual(MARK_MOVES);
});

it('logs a failure to read the tickers instead of stopping the service', async () => {
  const { storage, cleaner } = setup();
  const error = new Error('disk error');
  vi.spyOn(storage.markets, 'ids').mockImplementationOnce(() => {
    throw error;
  });
  await cleaner.run();
  expect(vi.mocked(console.error).mock.calls).toEqual([['Cannot delete old data', error]]);
});

it('stops after close', async () => {
  const { storage, cuts, cleaner } = setup();
  for (const id of [0, 1]) store(storage, id, hoursBefore(5));
  storage.marks.add({ market: 1, ts: CUT, price: 50_000, direction: 1 });
  const cleaning = cleaner.run();
  await setImmediate();
  cleaner.close();
  const left = countTrades(storage, 0);
  expect(left).toBeGreaterThan(1); // closed in the middle
  await cleaning;
  expect(countTrades(storage, 0)).toBe(left);
  expect(cuts).toEqual([0]);
  expect(keptMoves(storage, 1)).toBeNull();

  storage.close(); // nothing is read either
  clock.passedMs += HOUR;
  await cleaner.run();
  expect(cuts).toEqual([0]);
  expect(console.error).not.toHaveBeenCalled();
});
