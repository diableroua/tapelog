import { expect, it } from 'vitest';
import { highlightedIndex } from './helpers';

const options = ['BTC', 'ETH', 'SOL'].map((value) => ({ value }));

it('follows the highlighted option to its new row', () => {
  expect(highlightedIndex(options, 'ETH')).toBe(1);
  expect(highlightedIndex([options[1]!, options[2]!, options[0]!], 'ETH')).toBe(0);
  expect(highlightedIndex([options[2]!, options[0]!, options[1]!], 'ETH')).toBe(2);
});

it('highlights the first row when the option is gone or none was highlighted', () => {
  expect(highlightedIndex(options, 'DOGE')).toBe(0);
  expect(highlightedIndex(options, null)).toBe(0);
  expect(highlightedIndex([], 'ETH')).toBe(0);
});
