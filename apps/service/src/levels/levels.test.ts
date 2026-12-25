import { expect, it, vi } from 'vitest';
import { Ingest } from '../feed/Ingest.ts';
import { openStorage } from '../storage/index.ts';
import { market } from '../testing/market.ts';
import { storeAll } from '../testing/storeAll.ts';
import { makeTrades } from '../testing/trades.ts';
import { BarCache } from './BarCache.ts';
import { levelDetail } from './levelDetail.ts';
import { levelRows } from './levelRows.ts';

/** Storing a day of trades takes seconds when all test files run at once. */
vi.setConfig({ testTimeout: 30_000 });

it('levels keep all volume and count visits', () => {
  const trades = makeTrades(1);
  const storage = storeAll(trades);
  const query = {
    fromTs: 0,
    toTs: trades.at(-1)!.ts + 60_000,
    step: 50,
    xBps: 20,
    horizonMs: 3600_000,
  };
  const rows = levelRows(storage, new BarCache(storage), market, query);
  const usd = trades.reduce((sum, t) => sum + t.price * t.qty, 0);
  expect(rows.reduce((sum, r) => sum + r.buyUsd + r.sellUsd, 0)).toBeCloseTo(usd, 0);
  expect(rows.reduce((sum, r) => sum + r.trades, 0)).toBe(trades.length);
  expect(rows.some((r) => r.held > 0 && r.broken > 0 && r.largest)).toBe(true);
  expect(rows.every((r) => Number.isInteger(r.level) && r.price === r.level * 50)).toBe(true);
  const level = rows.find((r) => r.visits > 2 && r.largest)!;
  const detail = levelDetail(storage, new BarCache(storage), market, level.level, query);
  expect(detail.visits).toHaveLength(level.visits);
  expect(detail.series[0]!.usd).toBe(level.largest!.usd);
});

it('does not judge visits by prices after a hole', () => {
  const trades = (id: number, startTs: number, prices: number[]) =>
    prices.map((price, i) => ({
      id: id + i,
      ts: startTs + i * 1000,
      price,
      qty: 1,
      side: 1 as const,
    }));
  const storage = openStorage(':memory:');
  for (const part of [
    trades(1, 0, [50_005, 50_015]),
    trades(100, 1_800_000, [49_000, 49_020, 49_021]),
  ]) {
    const ingest = new Ingest({ storage, market });
    for (const trade of part) ingest.push(trade);
    ingest.commit(true);
  }
  const query = { fromTs: 0, toTs: 2_000_000, step: 10, xBps: 20, horizonMs: 60_000 };
  expect(
    levelRows(storage, new BarCache(storage), market, query).map((row) => [
      row.level,
      row.visits,
      row.held + row.broken,
    ]),
  ).toEqual([
    [5001, 1, 0],
    [5000, 0, 0],
    [4902, 1, 0],
    [4900, 0, 0],
  ]);
  expect(levelDetail(storage, new BarCache(storage), market, 5001, query).visits[0]!.result).toBe(
    'unknown',
  );
  expect(
    levelDetail(storage, new BarCache(storage), market, 4902, query).visits[0]!.result,
  ).toBeNull();
});

it('decides visits near the end of a past period by what happened after it', () => {
  const prices = [50_005, 50_015, 50_200, 50_205];
  const trades = prices.map((price, i) => ({
    id: i,
    ts: i * 1000,
    price,
    qty: 1,
    side: 1 as const,
  }));
  const query = { fromTs: 0, toTs: 2000, step: 10, xBps: 20, horizonMs: 60_000 };
  const storage = storeAll(trades);
  expect(levelDetail(storage, new BarCache(storage), market, 5001, query).visits).toMatchObject([
    { ts: 1000, result: 'broken' },
  ]);
  const rows = levelRows(storage, new BarCache(storage), market, query);
  expect(rows.find((row) => row.level === 5001)).toMatchObject({ visits: 1, broken: 1 });
  expect(rows.find((row) => row.level === 5020)?.visits ?? 0).toBe(0);
});

it('does not lose a visit at the end of a period when the next trade comes a little late', () => {
  const trades = [50_005, 50_015, 50_016].map((price, i) => ({
    id: i,
    ts: [0, 1900, 66_000][i]!,
    price,
    qty: 1,
    side: 1 as const,
  }));
  const query = { fromTs: 0, toTs: 2000, step: 10, xBps: 20, horizonMs: 60_000 };
  const storage = storeAll(trades);
  expect(levelDetail(storage, new BarCache(storage), market, 5001, query).visits).toMatchObject([
    { result: 'none' },
  ]);
});
