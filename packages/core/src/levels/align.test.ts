import { describe, expect, it } from 'vitest';
import { DEFAULTS } from '../params.ts';
import { alignShift, confirmThreshold, median } from './align.ts';

const SHARE = DEFAULTS.maxOffsetShare;

describe('median', () => {
  it('takes the middle value, or the mean of the two middle ones', () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([7])).toBe(7);
  });

  it('has no value without values', () => {
    expect(median([])).toBeNull();
  });

  it('does not reorder its input', () => {
    const values = [3, 1, 2];
    median(values);
    expect(values).toEqual([3, 1, 2]);
  });
});

describe('alignShift', () => {
  it('rounds the median offset to whole steps', () => {
    expect(alignShift([7.1, 7.3, 9], 10, 50_000, SHARE)).toEqual({ offset: 7.3, shift: 1 });
    expect(alignShift([-47.2, -47.4, -46.9, -47.2], 10, 90_000, SHARE)).toEqual({
      offset: -47.2,
      shift: -5,
    });
    expect(alignShift([4.9, 2, 3], 10, 50_000, SHARE)).toEqual({ offset: 3, shift: 0 });
    expect(alignShift([0.5, 0.6, 0.7], 2, 100, SHARE)).toEqual({ offset: 0.6, shift: 0 });
  });

  it('never gives a negative zero', () => {
    expect(Object.is(alignShift([-3], 10, 50_000, SHARE).shift, 0)).toBe(true);
  });

  it('does not align markets without common seconds', () => {
    expect(alignShift([], 10, 50_000, SHARE)).toEqual({ offset: null, shift: null });
  });

  it('does not align markets more than 2% of price apart', () => {
    expect(alignShift([1000], 10, 50_000, SHARE)).toEqual({ offset: 1000, shift: 100 }); // exactly 2%
    expect(alignShift([1000.1], 10, 50_000, SHARE)).toEqual({ offset: 1000.1, shift: null });
    expect(alignShift([-1000.1], 10, 50_000, SHARE)).toEqual({ offset: -1000.1, shift: null });
  });
});

describe('confirmThreshold', () => {
  it('takes the nearest-rank percentile', () => {
    // 80% of 5 values is 4: the fourth smallest
    expect(confirmThreshold([50, 10, 40, 20, 30], 80)).toBe(40);
    // 80% of 10 values is 8: the eighth smallest
    expect(confirmThreshold([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 80)).toBe(8);
    // 80% of 4 values is 3.2, rounded up to 4: the largest
    expect(confirmThreshold([1, 2, 3, 4], 80)).toBe(4);
    expect(confirmThreshold([5], 80)).toBe(5);
    expect(confirmThreshold([3, 1, 2], 0)).toBe(1);
    expect(confirmThreshold([3, 1, 2], 100)).toBe(3);
  });

  it('has no threshold without volumes', () => {
    expect(confirmThreshold([], 80)).toBeNull();
  });
});
