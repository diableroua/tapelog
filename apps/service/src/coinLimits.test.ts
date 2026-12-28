import { expect, it } from 'vitest';
import { readCoinLimits } from './coinLimits.ts';

it('takes $100M, $50M and 3 days when nothing is set', () => {
  expect(readCoinLimits({})).toEqual({
    inUsd: 100_000_000,
    outUsd: 50_000_000,
    outMs: 259_200_000, // 3 × 24 × 60 × 60 × 1000
  });
});

it('reads each limit from its variable', () => {
  const env = {
    TAPELOG_COIN_IN_USD: '2e8',
    TAPELOG_COIN_OUT_USD: '70000000',
    TAPELOG_COIN_OUT_DAYS: '0.5',
  };
  expect(readCoinLimits(env)).toEqual({
    inUsd: 200_000_000,
    outUsd: 70_000_000,
    outMs: 43_200_000,
  });
});

it.each(['TAPELOG_COIN_IN_USD', 'TAPELOG_COIN_OUT_USD', 'TAPELOG_COIN_OUT_DAYS'])(
  'refuses a value of %s that is not a positive number',
  (name) => {
    for (const text of ['', 'abc', '0', '-1', 'Infinity'])
      expect(() => readCoinLimits({ [name]: text })).toThrow(name);
  },
);

it('refuses a lower limit above the upper one, but not an equal one', () => {
  expect(() => readCoinLimits({ TAPELOG_COIN_OUT_USD: '100000001' })).toThrow(
    'TAPELOG_COIN_OUT_USD',
  );
  expect(() => readCoinLimits({ TAPELOG_COIN_IN_USD: '49999999' })).toThrow('TAPELOG_COIN_IN_USD');
  expect(readCoinLimits({ TAPELOG_COIN_OUT_USD: '100000000' }).outUsd).toBe(100_000_000);
});
