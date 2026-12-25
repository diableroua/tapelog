import type { SeriesRow } from '@tapelog/contracts';
import type { Bar } from '@tapelog/core';
import { expect, it } from 'vitest';
import { openStorage } from '../storage/index.ts';
import { settle } from './settle.ts';

/**
 * A buy series known at 100 s that moved the price from 100 to 102. Spec, Terms and Labels: retention is the move
 * from the price before the series 10 s, 1 min and 5 min after it became known, from 1-second bars; a pushed series
 * is reverted when it lost at least 50 % of its effect within 1 min, here at a price of 101 or lower.
 */
const KNOWN_TS = 100_000;
const flat = (ts: number, price: number): Bar => ({
  ts,
  open: price,
  high: price,
  low: price,
  close: price,
});
const bars: Bar[] = [
  flat(99_000, 100),
  flat(100_000, 102),
  { ts: 105_000, open: 102, high: 102, low: 101, close: 101 }, // half of the effect lost: reverted when it ends
  flat(109_000, 101.5), // the last bar ended by 10 s after: (101.5 / 100 - 1) * 10 000 = 150 bps
  flat(159_000, 103), // by 1 min: 300 bps
  flat(399_000, 104), // by 5 min: 400 bps
];
const REVERTED_TS = 106_000;

function storeSeries(label: SeriesRow['label']) {
  const storage = openStorage(':memory:');
  const row: SeriesRow = {
    market: 0,
    knownTs: KNOWN_TS,
    side: 1,
    startTs: KNOWN_TS - 80,
    priceBefore: 100,
    lastPrice: 102,
    usd: 1_000_000,
    trades: 3,
    effectBps: 200,
    sizeRank: 99.5,
    efficiency: label === 'pushed' ? 95 : label === 'absorbed' ? 5 : 50,
    label,
    ret10: null,
    ret60: null,
    ret300: null,
    revertedTs: null,
  };
  storage.series.add([row]);
  storage.bars.add(0, bars, []);
  return storage;
}

const aftermathOf = (storage: ReturnType<typeof storeSeries>) => {
  const [{ ret10, ret60, ret300, revertedTs }] = storage.series.since(0, 0) as [SeriesRow];
  return { ret10, ret60, ret300, revertedTs };
};

it('records a reversal only for a pushed series', () => {
  const now = KNOWN_TS + 400_000;
  const result = (['pushed', 'absorbed', null] as const).map((label) => {
    const storage = storeSeries(label);
    settle(storage, 0, 0, now);
    return aftermathOf(storage).revertedTs;
  });
  expect(result).toEqual([REVERTED_TS, null, null]);
});

it('fills in retention and a reversal as each becomes known', () => {
  const storage = storeSeries('pushed');
  settle(storage, 0, 0, KNOWN_TS + 30_000);
  expect(aftermathOf(storage)).toEqual({
    ret10: expect.closeTo(150, 9),
    ret60: null,
    ret300: null,
    revertedTs: REVERTED_TS,
  });
  settle(storage, 0, 0, KNOWN_TS + 400_000);
  expect(aftermathOf(storage)).toEqual({
    ret10: expect.closeTo(150, 9),
    ret60: expect.closeTo(300, 9),
    ret300: expect.closeTo(400, 9),
    revertedTs: REVERTED_TS,
  });
});
