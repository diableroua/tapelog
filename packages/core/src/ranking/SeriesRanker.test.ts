import { describe, expect, it } from 'vitest';
import { sizeBin } from './bins.ts';
import { SeriesRanker } from './SeriesRanker.ts';

// docs/spec.md, Terms: efficiency is the percentile of the effect among series of the same size class over the
// past 24 h; classes are size percentiles 0–90, 90–99, 99–100.
describe('SeriesRanker', () => {
  /**
   * 1000 past series with size bins 0, 2, ..., 1998, so a probe of odd bin b has (b + 1) / 2 sizes below it
   * and none equal: its size rank is (b + 1) / 20. Their classes follow from the same count: the 900 smallest
   * in class 0, the next 90 in class 1, the 10 largest in class 2. Effects tell the classes apart: bin 100 in
   * class 0, 300 in class 1, 500 in class 2.
   */
  const probe = (size: number, effect = 300) => {
    const ranker = new SeriesRanker({ windowMs: 1_000_000, classBounds: [90, 99] });
    for (let i = 0; i < 1000; i++) {
      const sizeClass = [900, 990].filter((bound) => i >= bound).length;
      ranker.add(i, 2 * i, [100, 300, 500][sizeClass]!, sizeClass);
    }
    return ranker.rank(1000, size, effect);
  };

  // Effect 300 against each class: all 900 below (100), all 90 equal and counted half (50), all 10 above (0).
  it('puts size rank 90 into the middle class and ranks its effect there only', () => {
    expect(probe(1797)).toEqual({ sizeRank: 89.9, sizeClass: 0, efficiency: 100 });
    expect(probe(1799)).toEqual({ sizeRank: 90, sizeClass: 1, efficiency: 50 });
  });

  it('puts size rank 99 into the top class and ranks its effect there only', () => {
    expect(probe(1977)).toEqual({ sizeRank: 98.9, sizeClass: 1, efficiency: 50 });
    expect(probe(1979)).toEqual({ sizeRank: 99, sizeClass: 2, efficiency: 0 });
  });

  it('adds a ranked series to the class it got', () => {
    const ranker = new SeriesRanker({ windowMs: 1_000_000, classBounds: [90, 99] });
    // The first series only fills the window; the second, larger one is ranked 100 into the top class,
    // which is empty, so its efficiency is not known yet.
    expect(ranker.rank(0, 10, 300)).toBe(undefined);
    expect(ranker.rank(1, 20, 300)).toEqual({ sizeRank: 100, sizeClass: 2, efficiency: undefined });
    // The third is ranked against the second alone in the top class: its effect 400 is above 300.
    expect(ranker.rank(2, 30, 400)).toEqual({ sizeRank: 100, sizeClass: 2, efficiency: 100 });
  });

  it('splits classes by the bounds it is given', () => {
    // Three bounds make four classes of 250 series each, with effect bins 100, 300, 500 and 700.
    const rank = (size: number) => {
      const ranker = new SeriesRanker({ windowMs: 1_000_000, classBounds: [25, 50, 75] });
      for (let i = 0; i < 1000; i++) {
        const sizeClass = Math.floor(i / 250);
        ranker.add(i, 2 * i, [100, 300, 500, 700][sizeClass]!, sizeClass);
      }
      return ranker.rank(1000, size, 500);
    };
    // Effect 500 is above all of class 1, equal to all of class 2 and below all of class 3.
    expect(rank(599)).toEqual({ sizeRank: 30, sizeClass: 1, efficiency: 100 });
    expect(rank(1199)).toEqual({ sizeRank: 60, sizeClass: 2, efficiency: 50 });
    expect(rank(1599)).toEqual({ sizeRank: 80, sizeClass: 3, efficiency: 0 });
  });

  it('tells sizes apart up to e^24 dollars', () => {
    // ln 2.61e10 = 23.985 and ln 2.636e10 = 23.995: the last two bins below e^24.
    const smaller = sizeBin(2.61e10);
    const larger = sizeBin(2.636e10);
    expect([smaller, larger]).toEqual([2398, 2399]);
    const ranker = new SeriesRanker({ windowMs: 1_000_000, classBounds: [90, 99] });
    ranker.rank(0, smaller, 0);
    expect(ranker.rank(1, larger, 0)?.sizeRank).toBe(100); // the one size before it is smaller
    expect(ranker.rank(2, smaller, 0)?.sizeRank).toBe(25); // itself half, of two
  });
});
