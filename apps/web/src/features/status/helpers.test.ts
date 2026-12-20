import { expect, it } from 'vitest';
import { findGaps } from './helpers';

const loaded = [
	{ fromTs: 100_000, toTs: 200_000 },
	{ fromTs: 300_000, toTs: 400_000 },
];

it('finds missing parts of a period', () => {
	expect(findGaps({ loaded, lastTs: 400_000 }, 50_000, 500_000)).toEqual([
		{ from: 50_000, to: 100_000 },
		{ from: 200_000, to: 300_000 },
	]);
	expect(findGaps({ loaded, lastTs: 450_000 }, 310_000, 500_000)).toEqual([{ from: 400_000, to: 450_000 }]);
	expect(findGaps({ loaded, lastTs: 405_000 }, 120_000, 190_000)).toEqual([]);
	expect(findGaps({ loaded, lastTs: 405_000 }, 210_000, 250_000)).toEqual([{ from: 210_000, to: 250_000 }]);
});
