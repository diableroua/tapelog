import { expect, it } from 'vitest';
import { inRange } from './helpers';

it('keeps levels that reach into the range', () => {
	const rows = [1050, 1010, 1000, 990, 980, 900].map((price) => ({ price }));
	expect(inRange(rows, 10, 1000, 1).map((row) => row.price)).toEqual([1010, 1000, 990]);
	expect(inRange(rows, 10, 1000, 0)).toBe(rows);
	expect(inRange(rows, 10, null, 1)).toBe(rows);
});
