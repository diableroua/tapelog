import { expect, it } from 'vitest';
import { meanAfterFees } from './helpers';

it('averages only finished marks', () => {
  const marks = [{ moves: [30, null] }, { moves: [10, null] }, { moves: [null, null] }];
  expect(meanAfterFees(marks, 0, 10)).toEqual({ mean: 10, count: 2 });
  expect(meanAfterFees(marks, 1, 10)).toEqual({ mean: null, count: 0 });
});
