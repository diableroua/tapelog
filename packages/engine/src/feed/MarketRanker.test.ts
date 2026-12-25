import { DAY } from '@tapelog/core';
import { describe, expect, it } from 'vitest';
import type { RankEntry, Segment } from '../storage/index.ts';
import { openMemory } from '../testing/openMemory.ts';
import { MarketRanker, UNRANKED, hasFullWindow, warmupFrom } from './MarketRanker.ts';

const segment = (id: number, fromTs: number, toTs: number): Segment => ({
  id,
  firstId: id,
  lastId: id,
  fromTs,
  toTs,
});

it('continues the warm-up across short holes and starts it again after longer ones', () => {
  const storage = openMemory(); // without bars a segment is covered from its start
  const segments = [
    segment(1, 0, 1000),
    segment(2, 301_000, 400_000), // exactly 5 min later
    segment(3, 700_001, 800_000), // 1 ms more
    segment(4, 1_100_000, 700_000 + DAY), // 5 min, but with the one before more than 5 min in 24 h
  ];
  expect(segments.map((_, i) => warmupFrom(storage, 0, segments, i))).toEqual([
    0, 0, 700_001, 1_100_000,
  ]);
  expect(hasFullWindow(storage, 0, segments)).toBe(false);
  expect(hasFullWindow(storage, 0, segments.slice(0, 2))).toBe(false);
  expect(hasFullWindow(storage, 0, [...segments.slice(0, 2), segment(5, 400_000, DAY - 1)])).toBe(
    false,
  );
  expect(hasFullWindow(storage, 0, [...segments.slice(0, 2), segment(5, 400_000, DAY)])).toBe(true);
});

/**
 * The 24 h before a probe: 100 series whose size bins are 0, 2, ..., 198, in the size class their rank puts them
 * in (spec, Terms: classes 0–90, 90–99, 99–100). Percentile with equal values counted as half: a probe at the odd
 * bin 2k + 1 has k + 1 series below it, so its size percentile is k + 1; at the even bin 2k it is k + 0.5.
 * The 9 series of class 1 (bins 180 to 196) have effect bins 100, 200, ..., 900.
 */
const past: RankEntry[] = Array.from({ length: 100 }, (_, k) => ({
  knownTs: 1001 + k,
  side: 1,
  size: 2 * k,
  effect: k >= 90 && k < 99 ? (k - 89) * 100 : 0,
  sizeClass: [90, 99].filter((bound) => k >= bound).length,
}));
/** Covered since 1000, so a probe from 1000 + DAY on is past the warm-up, and the past entries are in its window. */
const COVERED_FROM = 1000;
const RANKED_TS = COVERED_FROM + DAY;

const probe = (size: number, effect = 0, knownTs = RANKED_TS): RankEntry => ({
  knownTs,
  side: 1,
  size,
  effect,
  sizeClass: null,
});

describe('the tape', () => {
  // Spec, Labels: the tape shows series at or above the 90th size percentile; smaller ones are not stored.
  it.each([
    [159, 80],
    [177, 89],
    [178, 89.5],
  ])('does not keep a series of size bin %i, at the %d-th percentile', (size) => {
    const ranker = new MarketRanker(COVERED_FROM, past);
    expect(ranker.rank(probe(size), 1)).toBeUndefined();
  });

  it.each([
    [179, 90],
    [180, 90.5],
  ])('keeps a series of size bin %i, at the %d-th percentile', (size, sizeRank) => {
    const ranker = new MarketRanker(COVERED_FROM, past);
    expect(ranker.rank(probe(size), 1)).toMatchObject({ sizeRank });
  });
});

describe('the size class', () => {
  it.each([
    [178, 0], // 89.5
    [179, 1], // 90
    [196, 1], // 98.5
    [197, 2], // 99
  ])('of a series of size bin %i is %i', (size, sizeClass) => {
    const entry = probe(size);
    new MarketRanker(COVERED_FROM, past).rank(entry, 1);
    expect(entry.sizeClass).toBe(sizeClass);
  });

  // Spec, Terms: efficiency is the percentile of the effect among series of the same size class.
  it('ranks the efficiency of a series only among the effects of its class', () => {
    // Class 1 has effects 100..900: 500 has 4 below and 1 equal, (4 + 0.5) / 9 = 50 %. Class 0 has 90 effects of
    // 0, which would give 100 %.
    const ranker = new MarketRanker(COVERED_FROM, past);
    expect(ranker.rank(probe(179, 500), 1)).toEqual({ sizeRank: 90, efficiency: 50, label: null });
  });

  it('gives no efficiency to a series whose class has no series in the window', () => {
    const onlySmall = past.filter(({ sizeClass }) => sizeClass === 0);
    // 90 series below bin 181: percentile 100, class 2, which is empty.
    expect(new MarketRanker(COVERED_FROM, onlySmall).rank(probe(181, 500), 1)).toEqual({
      sizeRank: 100,
      efficiency: null,
      label: null,
    });
  });

  // Spec, Labels: only for series at or above the 99th size percentile.
  it('labels no series below the 99th size percentile, however strong its effect', () => {
    // Bin 196: 98.5; effect 1000 is above all of class 1, efficiency 100 and a positive effect.
    const ranker = new MarketRanker(COVERED_FROM, past);
    expect(ranker.rank(probe(196, 1000), 5)).toEqual({
      sizeRank: 98.5,
      efficiency: 100,
      label: null,
    });
  });
});

describe('the warm-up', () => {
  // Spec, Terms: the first 24 h of trades get no percentiles or labels; large series are still shown.
  it('keeps a large series without ranks 1 ms before 24 h of coverage, and ranks it at exactly 24 h', () => {
    const early = new MarketRanker(COVERED_FROM, past).rank(probe(199, 0, RANKED_TS - 1), 1);
    expect(early).toEqual(UNRANKED);
    const onTime = new MarketRanker(COVERED_FROM, past).rank(probe(199, 0, RANKED_TS), 1);
    expect(onTime).toMatchObject({ sizeRank: 100 });
  });

  it('does not keep a small series during the warm-up', () => {
    const ranker = new MarketRanker(COVERED_FROM, past);
    expect(ranker.rank(probe(100, 0, RANKED_TS - 1), 1)).toBeUndefined();
  });

  it('starts the warm-up at the first series when the coverage is not given', () => {
    const ranker = new MarketRanker();
    // The first series has nothing to compare with.
    expect(ranker.rank(probe(50, 0, 5000), 1)).toBeUndefined();
    // Larger than all before it: kept, ranked only from 24 h after the first series.
    expect(ranker.rank(probe(60, 0, 5000 + DAY - 1), 1)).toEqual(UNRANKED);
    expect(ranker.rank(probe(70, 0, 5000 + DAY), 1)).toMatchObject({ sizeRank: 100 });
  });
});
