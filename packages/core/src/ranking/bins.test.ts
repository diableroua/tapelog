import { describe, expect, it } from 'vitest';
import { EFFECT_BINS, effectBin, sizeBin } from './bins.ts';

// Stored ranks depend on these bins (packages/core/CLAUDE.md): a change makes old rows incomparable with new ones.
describe('sizeBin', () => {
  it('puts sizes into bins of 1% of ln(USD) from $1', () => {
    expect(sizeBin(1)).toBe(0);
    expect(sizeBin(Math.E)).toBe(100); // ln e = 1
    expect(sizeBin(10)).toBe(230); // ln 10 = 2.3026
    expect(sizeBin(1000)).toBe(690); // ln 1000 = 6.9078
  });

  it('puts sizes below $1 into the first bin', () => {
    expect(sizeBin(0.5)).toBe(0);
    expect(sizeBin(0)).toBe(0);
  });
});

describe('effectBin', () => {
  it('puts effects into bins of 0.01 bps with zero in the middle', () => {
    expect(EFFECT_BINS).toBe(20_001);
    expect(effectBin(0)).toBe(10_000);
    expect(effectBin(1.23)).toBe(10_123);
    expect(effectBin(-0.004)).toBe(10_000);
    expect(effectBin(-0.006)).toBe(9_999);
  });

  it('spans −100 to +100 bps with the first and last bins', () => {
    expect(effectBin(-100)).toBe(0);
    expect(effectBin(100)).toBe(EFFECT_BINS - 1);
  });
});
