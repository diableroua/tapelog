import { expect, it } from 'vitest';
import { areShortHoles } from './params.ts';

it('adds holes up to decide whether they are short', () => {
  expect(areShortHoles([])).toBe(true);
  expect(areShortHoles([{ fromTs: 0, toTs: 300_000 }])).toBe(true);
  expect(areShortHoles([{ fromTs: 0, toTs: 300_001 }])).toBe(false);
  expect(
    areShortHoles([
      { fromTs: 0, toTs: 180_000 },
      { fromTs: 600_000, toTs: 780_000 },
    ]),
  ).toBe(false);
});
