import { expect, it } from 'vitest';
import { bps, exactPrice, levelTitle, signedPrice, signedUsd, usd } from './format';

it('usd changes units where rounding does', () => {
  expect([0, 999, 1000, 999_499, 999_500, 99_940_000, 99_960_000, 999_600_000].map(usd)).toEqual([
    '0',
    '999',
    '1K',
    '999K',
    '1.0M',
    '99.9M',
    '100M',
    '1.00B',
  ]);
  expect(signedUsd(-43_000)).toBe('−43K');
});

it('price has as many digits as its step', () => {
  const prices = [
    exactPrice(46_500, 50),
    exactPrice(1541.5, 0.5),
    exactPrice(3 * 0.1, 0.1),
    exactPrice(0.00000408, 1e-8),
    exactPrice(0.0494, 0.00002),
  ];
  expect(prices).toEqual(['46500', '1541.5', '0.3', '0.00000408', '0.04940']);
  expect([signedPrice(12.34, 0.1), signedPrice(-0.5, 1), signedPrice(0, 1)]).toEqual([
    '+12.3',
    '−1',
    '+0',
  ]);
});

it('bps has no sign for zero and a dot for unknown', () => {
  expect([1.26, -3, -0.04, null].map((value) => bps(value))).toEqual(['+1.3', '−3.0', '0.0', '·']);
});

it('titles a level by its price bounds', () => {
  expect(levelTitle(9512, 10)).toBe('95120–95130');
  expect(levelTitle(7, 0.5)).toBe('3.5–4.0');
  expect(levelTitle(5, 0.00002)).toBe('0.00010–0.00012');
});
