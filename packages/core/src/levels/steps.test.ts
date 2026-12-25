import { expect, it } from 'vitest';
import { baseStepFor, stepsFrom } from './steps.ts';

it('takes a round step near 0.02% of price', () => {
  expect(baseStepFor(46_500, 0.1)).toBe(10); // 9.3
  expect(baseStepFor(1540, 0.01)).toBe(0.2); // 0.308: 1.54 times 0.2, but 0.5 is 1.62 times more
  expect(baseStepFor(2000, 0.01)).toBe(0.5); // 0.4
  expect(baseStepFor(0.0494, 0.00001)).toBe(0.00001); // 0.00000988 is below one tick
  expect(baseStepFor(0.0000032, 1e-8)).toBe(1e-8);
  expect(baseStepFor(100, 0.025)).toBe(0.05); // 0.02 cannot be formed from this tick
});

it('offers multiples of the base step', () => {
  expect(stepsFrom(10)).toEqual([10, 20, 50, 100, 200]);
  expect(stepsFrom(0.5)).toEqual([0.5, 1, 2, 5, 10]);
  expect(stepsFrom(0.2)).toEqual([0.2, 1, 2, 5, 10]); // 0.5 is not a multiple
  expect(stepsFrom(1e-8)).toEqual([1e-8, 2e-8, 5e-8, 1e-7, 2e-7]);
});
