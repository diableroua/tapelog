import { expect, it } from 'vitest';
import { unitNote } from './unitNote';

it('marks a column whose prices are converted to the unit of Binance', () => {
  expect(unitNote(1)).toBeNull();
  expect(unitNote(1000)).toEqual({
    text: '×1000',
    hint: 'Prices are converted to the unit of Binance: ×1000',
  });
  expect(unitNote(0.001)?.text).toBe('×0.001');
});
