import { expect, it } from 'vitest';
import { readFixture } from './fixtures/readFixture.ts';
import { tickSize, toTickers, type RawMeta } from './tickers.ts';

it('offers listed perpetuals, the most traded first', () => {
  // MATIC is delisted. kPEPE is priced per 1000 coins, as 1000PEPEUSDT on Binance.
  expect(toTickers(readFixture<RawMeta>('metaAndAssetCtxs.json'))).toEqual([
    {
      symbol: 'BTC',
      base: 'BTC',
      contractSize: null,
      tickSize: 1,
      price: 45378,
      volumeUsd: 3072900119.6244921684,
    },
    {
      symbol: 'ETH',
      base: 'ETH',
      contractSize: null,
      tickSize: 0.1,
      price: 1497.1,
      volumeUsd: 628306431.51256001,
    },
    {
      symbol: 'kPEPE',
      base: '1000PEPE',
      contractSize: null,
      tickSize: 0.000001,
      price: 0.003959,
      volumeUsd: 6129058.1345300004,
    },
    {
      symbol: 'PAXG',
      base: 'PAXG',
      contractSize: null,
      tickSize: 0.1,
      price: 3619.9,
      volumeUsd: 779644.9915000004,
    },
    {
      symbol: 'HMSTR',
      base: 'HMSTR',
      contractSize: null,
      tickSize: 0.000001,
      price: 0.000094,
      volumeUsd: 1804.094368,
    },
  ]);
});

it('lists a perpetual without a price as one whose price and tick are unknown', () => {
  const universe = [
    { name: 'BTC', szDecimals: 5 },
    { name: 'NULL', szDecimals: 1 },
    { name: 'GONE', szDecimals: 1, isDelisted: true },
    { name: 'CUT', szDecimals: 1 },
  ];
  const contexts = [
    { markPx: '45378', dayNtlVlm: '7' },
    { markPx: null, dayNtlVlm: '5' },
    { markPx: '1', dayNtlVlm: '1' },
  ];
  const told = toTickers([{ universe }, contexts]).map((item) => [
    ...[item.symbol, item.tickSize, item.price, item.volumeUsd],
  ]);
  expect(told).toEqual([
    ['BTC', 1, 45378, 7],
    ['NULL', null, null, 5],
    ['CUT', null, null, null],
  ]);
});

it('finds the tick from 5 significant figures, the decimals the size leaves and whole dollars', () => {
  // The ticks of these prices were seen in order books on 2026-12-21.
  expect(tickSize(45325, 5)).toBe(1);
  expect(tickSize(3623.376, 3)).toBe(0.1);
  expect(tickSize(647.36, 2)).toBe(0.01);
  expect(tickSize(0.45075, 1)).toBe(0.00001);
  expect(tickSize(0.041909, 0)).toBe(0.000001);
  // 6 decimals at most, fewer when sizes have decimals.
  expect(tickSize(0.01223, 1)).toBe(0.00001);
  expect(tickSize(0.000094, 0)).toBe(0.000001);
  // The tick changes where the price crosses a power of ten.
  expect(tickSize(999.99, 2)).toBe(0.01);
  expect(tickSize(1000, 2)).toBe(0.1);
  // Whole prices are always allowed, so the tick never grows above 1.
  expect(tickSize(123_456, 5)).toBe(1);
});
