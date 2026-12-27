import { expect, it } from 'vitest';
import { bps } from '../../lib';
import { hasNothing, share } from './helpers';

it('writes a share as a whole percent, an unknown one as any unknown value', () => {
  expect([0, 1 / 3, 2 / 3, 1].map(share)).toEqual(['0%', '33%', '67%', '100%']);
  expect(share(null)).toBe(bps(null));
});

it('has nothing to show only when this ticker has no marks and no ticker has a result', () => {
  const none = { mean: null, correct: null, count: 0 };
  const some = { mean: 5, correct: 1, count: 1 };
  const mark = {
    ...{ id: 1, market: 0, ts: 0, price: 1, direction: 1 as const },
    moves: [null, null, null],
  };
  expect(hasNothing({ marks: [], all: [none, none, none] })).toBe(true);
  expect(hasNothing({ marks: [mark], all: [none, none, none] })).toBe(false);
  expect(hasNothing({ marks: [], all: [some, none, none] })).toBe(false);
  expect(hasNothing({ marks: [], all: [none, none, some] })).toBe(false);
});
