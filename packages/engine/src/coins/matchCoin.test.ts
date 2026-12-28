import type { Ticker } from '@tapelog/contracts';
import { expect, it } from 'vitest';
import { isSamePrice, scaleTo, splitBase } from './matchCoin.ts';

it.each([
  ['1000PEPE', 1000, 'PEPE'],
  ['10000SATS', 10_000, 'SATS'],
  ['1MBABYDOGE', 1_000_000, 'BABYDOGE'],
  ['1INCH', 1, '1INCH'],
  ['BTC', 1, 'BTC'],
  ['1000', 1, '1000'],
])('reads %s as %d of %s', (base, multiplier, coin) => {
  expect(splitBase(base)).toEqual({ multiplier, coin });
});

const ticker = (base: string): Ticker => ({
  symbol: `${base}USDT`,
  base,
  contractSize: null,
  tickSize: 0.1,
  price: 1,
  volumeUsd: 1,
});

it.each([
  ['1000PEPE', 'PEPE', 1000],
  ['1000PEPE', '1000PEPE', 1],
  ['TAG', '1000TAG', 0.001],
  ['1000SATS', '10000SATS', 0.1],
])('converts to %s the prices of %s by %d', (base, other, scale) => {
  expect(scaleTo(base, ticker(other))).toBe(scale);
});

it('gives no scale between two coins', () => {
  expect(scaleTo('ON', ticker('ONDO'))).toBeUndefined();
});

it.each([
  [0.24, 0.174, true], // INIT on OKX and Binance
  [59.1, 113.27, false], // QNT on OKX and Binance
  [150, 100, true],
  [2.1, 1.4, true], // exactly 1.5, but 1.5000000000000002 in floating point, as the two below
  [0.27, 0.18, true],
  [0.0027, 0.0018, true],
  [150.01, 100, false],
])('compares the prices %d and %d', (price, reference, same) => {
  expect(isSamePrice(price, reference)).toBe(same);
  expect(isSamePrice(reference, price)).toBe(same);
});
