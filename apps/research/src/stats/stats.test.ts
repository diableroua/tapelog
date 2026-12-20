import { expect, it } from 'vitest';
import { blockBootstrap, median } from './stats.ts';

it('statistics', () => {
	expect(median([3, 1, 2])).toBe(2);
	expect(median([4, 1, 2, 3])).toBe(2.5);
	expect(blockBootstrap([[1, 1], [1]])).toEqual([1, 1]);
	const [low, high] = blockBootstrap(Array.from({ length: 100 }, (_, i) => [i % 2]));
	expect(low).toBeGreaterThan(0.35);
	expect(low).toBeLessThan(0.45);
	expect(high).toBeGreaterThan(0.55);
	expect(high).toBeLessThan(0.65);
});
