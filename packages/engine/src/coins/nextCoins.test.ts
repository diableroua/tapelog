import { HOUR } from '@tapelog/core';
import type { ListedTicker } from '@tapelog/exchanges';
import { expect, it } from 'vitest';
import { nextCoins, turnoverOf, type ChosenCoin, type Turnover } from './nextCoins.ts';

const limits = { inUsd: 100_000_000, outUsd: 50_000_000, outMs: 72 * HOUR };
const T = 1_800_000_000_000;

const whole = (usd: Map<string, number>): Turnover => ({ usd, incomplete: new Set() });
const turnover = (usd: number) => whole(new Map([['PEPE', usd]]));
/** At least this much: a ticker of the coin has an unknown turnover. */
const atLeast = (usd: number) => ({ ...turnover(usd), incomplete: new Set(['PEPE']) });
const chosen = (belowMs: number | null, checkedTs = T): ChosenCoin[] => [
  { base: 'PEPE', belowMs, checkedTs },
];

it('takes in a coin from the upper limit on', () => {
  const found = new Map([
    ['IN', 100_000_000],
    ['OUT', 99_999_999],
  ]);
  expect(nextCoins([], whole(found), limits, T)).toEqual([
    { base: 'IN', belowMs: null, checkedTs: T },
  ]);
});

it('keeps a chosen coin at the upper limit or above once', () => {
  for (const usd of [100_000_000, 150_000_000]) {
    expect(nextCoins(chosen(5 * HOUR), turnover(usd), limits, T + HOUR)).toEqual(
      chosen(null, T + HOUR),
    );
  }
});

it('counts nothing for a chosen coin that is not below the lower limit', () => {
  for (const usd of [60_000_000, 50_000_000]) {
    expect(nextCoins(chosen(5 * HOUR), turnover(usd), limits, T + HOUR)).toEqual(
      chosen(null, T + HOUR),
    );
  }
});

it('begins the count with the first check below the lower limit', () => {
  expect(nextCoins(chosen(null), turnover(49_999_999), limits, T + HOUR)).toEqual(
    chosen(0, T + HOUR),
  );
});

it('drops a coin after 72 h of hourly checks below the lower limit', () => {
  // The check at T is the first one below; the one at T + 71 h has counted 71 h.
  let coins = chosen(null, T - HOUR);
  for (let hour = 0; hour <= 71; hour += 1) {
    coins = nextCoins(coins, turnover(40_000_000), limits, T + hour * HOUR);
  }
  expect(coins).toEqual(chosen(71 * HOUR, T + 71 * HOUR));
  expect(nextCoins(coins, turnover(40_000_000), limits, T + 72 * HOUR)).toEqual([]);
});

it('starts the count again after one check at the lower limit', () => {
  const back = nextCoins(chosen(71 * HOUR), turnover(50_000_000), limits, T + HOUR);
  expect(back).toEqual(chosen(null, T + HOUR));
  expect(nextCoins(back, turnover(40_000_000), limits, T + 2 * HOUR)).toEqual(
    chosen(0, T + 2 * HOUR),
  );
});

it('counts a break between checks only up to 2 h', () => {
  const after = (ms: number) => nextCoins(chosen(10 * HOUR), turnover(0), limits, T + ms);
  expect(after(2 * HOUR)).toEqual(chosen(12 * HOUR, T + 2 * HOUR));
  expect(after(2 * HOUR + 1)).toEqual(chosen(10 * HOUR, T + 2 * HOUR + 1));
  // The computer slept for two days.
  expect(after(48 * HOUR)).toEqual(chosen(10 * HOUR, T + 48 * HOUR));
});

it('counts nothing when the clock was set back', () => {
  expect(nextCoins(chosen(10 * HOUR), turnover(0), limits, T - HOUR)).toEqual(
    chosen(10 * HOUR, T - HOUR),
  );
});

it('takes a coin without a turnover as below the lower limit', () => {
  expect(nextCoins(chosen(null), whole(new Map()), limits, T + HOUR)).toEqual(chosen(0, T + HOUR));
});

it('takes a coin that left in again only from the upper limit on', () => {
  const left = nextCoins(chosen(71 * HOUR), turnover(0), limits, T + HOUR);
  expect(left).toEqual([]);
  expect(nextCoins(left, turnover(99_000_000), limits, T + 2 * HOUR)).toEqual([]);
  expect(nextCoins(left, turnover(100_000_000), limits, T + 2 * HOUR)).toEqual(
    chosen(null, T + 2 * HOUR),
  );
});

const ticker = (
  symbol: string,
  base: string,
  volumeUsd: number | null,
  isCrypto?: boolean,
): ListedTicker => ({
  symbol,
  base,
  contractSize: null,
  tickSize: 0.1,
  price: 1,
  volumeUsd,
  ...(isCrypto !== undefined && { isCrypto }),
});

it('adds up the turnover of the crypto tickers of a coin', () => {
  const tickers = [
    ticker('BTCUSDT', 'BTC', 70_000_000, true),
    ticker('BTCUSDC', 'BTC', 40_000_000, true),
    ticker('TSLAUSDT', 'TSLA', 200_000_000, false),
    ticker('OLDUSDT', 'OLD', 300_000_000),
  ];
  expect(turnoverOf(tickers)).toEqual({
    usd: new Map([['BTC', 110_000_000]]),
    incomplete: new Set(),
  });
});

it('tells a coin whose turnover is not known whole, and never takes what is missing for zero', () => {
  const tickers = [
    ticker('BTCUSDT', 'BTC', 70_000_000, true),
    ticker('BTCUSDC', 'BTC', null, true),
    ticker('SOLUSDT', 'SOL', null, true),
    ticker('ETHUSDT', 'ETH', 0, true),
    ticker('TSLAUSDT', 'TSLA', null, false),
  ];
  expect(turnoverOf(tickers)).toEqual({
    usd: new Map([
      ['BTC', 70_000_000],
      ['SOL', 0],
      ['ETH', 0],
    ]),
    incomplete: new Set(['BTC', 'SOL']),
  });
});

it('neither counts nor ends the time of a coin that may be below the lower limit or not', () => {
  const same = (coins: ChosenCoin[], usd: number, ms: number) =>
    expect(nextCoins(coins, atLeast(usd), limits, T + ms)).toEqual(coins);
  same(chosen(null), 0, HOUR);
  same(chosen(5 * HOUR), 49_999_999, HOUR);
  // A known turnover below the limit would end its 72 h here.
  same(chosen(71 * HOUR), 49_999_999, HOUR);
  // As after a check that failed: 2 h to the next known one count, 3 h do not.
  expect(nextCoins(chosen(5 * HOUR), turnover(0), limits, T + 2 * HOUR)).toEqual(
    chosen(7 * HOUR, T + 2 * HOUR),
  );
  expect(nextCoins(chosen(5 * HOUR), turnover(0), limits, T + 3 * HOUR)).toEqual(
    chosen(5 * HOUR, T + 3 * HOUR),
  );
});

it('decides by the known part of a turnover when that reaches a limit', () => {
  expect(nextCoins(chosen(5 * HOUR), atLeast(50_000_000), limits, T + HOUR)).toEqual(
    chosen(null, T + HOUR),
  );
  expect(nextCoins([], atLeast(100_000_000), limits, T)).toEqual(chosen(null));
  expect(nextCoins([], atLeast(99_999_999), limits, T)).toEqual([]);
});
