import { expect, it } from 'vitest';
import { blockBootstrap, mean, median } from './stats.ts';

it('takes the middle value as the median, or the mean of the two middle ones', () => {
  expect(median([3, 1, 2])).toBe(2);
  expect(median([4, 1, 2, 3])).toBe(2.5);
  expect(mean([1, 2, 6])).toBe(3);
});

// docs/spec.md, Testing on history: "95% block bootstrap interval".
it('gives a zero-width interval when every case has the same value', () => {
  expect(blockBootstrap([[1, 1], [1]])).toEqual([1, 1]);
});

it('cuts the 2.5% and 97.5% tails of the resampled means', () => {
  // Four one-case blocks, one of them 1: a resample draws 4 blocks, so the count of 1s is Binomial(4, 1/4).
  // P(0) = 0.316, P(≤2) = 0.949, P(≤3) = 0.996: the 2.5% point is 0 ones, the 97.5% point 3 ones, mean 3/4.
  // With 2000 resamples the 97.5% point stays at 3 unless fewer than 51 have 3 or more (expected 102, sd 10).
  expect(blockBootstrap([[0], [0], [0], [1]])).toEqual([0, 0.75]);
});

it('weighs each block by its cases, not as one value', () => {
  // Three blocks of three zeros and one block of a single 8. At the 97.5% point (three draws of the 8, as above)
  // the mean is 3 × 8 over 3 + 3 cases = 4. Averaging block means instead would give 3 × 8 / 4 = 6.
  expect(blockBootstrap([[0, 0, 0], [0, 0, 0], [0, 0, 0], [8]])).toEqual([0, 4]);
});

it('spans about two standard errors around the mean of many independent blocks', () => {
  // 100 blocks of 0 or 1: mean 0.5, standard error 0.5 / √100 = 0.05, so about 0.40 to 0.60.
  const [low, high] = blockBootstrap(Array.from({ length: 100 }, (_, i) => [i % 2]));
  expect(low).toBeGreaterThan(0.38);
  expect(low).toBeLessThan(0.42);
  expect(high).toBeGreaterThan(0.58);
  expect(high).toBeLessThan(0.62);
});
