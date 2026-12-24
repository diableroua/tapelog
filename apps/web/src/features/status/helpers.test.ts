import { expect, it } from 'vitest';
import { gapsIn } from './helpers';

const gaps = [
	{ fromTs: 100_000, toTs: 200_000 },
	{ fromTs: 300_000, toTs: 300_500 },
];

it('cuts the gaps of the service to the period, short ones included', () => {
	expect(gapsIn(gaps, 0, 500_000)).toEqual(gaps);
	expect(gapsIn(gaps, 150_000, 300_200)).toEqual([
		{ fromTs: 150_000, toTs: 200_000 },
		{ fromTs: 300_000, toTs: 300_200 },
	]);
	expect(gapsIn(gaps, 200_000, 300_000)).toEqual([]);
	expect(gapsIn([], 0, 1)).toEqual([]);
});
