import { expect, it } from 'vitest';
import { DEFAULT_FILTERS } from './constants';
import { parseFilters, parseMinSize } from './helpers';

it('keeps valid saved filters and replaces the rest', () => {
	const saved = {
		...DEFAULT_FILTERS,
		market: 1,
		step: 5,
		period: { name: 'custom', from: 1, to: 2 },
		minUsd: 250_000,
	};
	expect(parseFilters(JSON.stringify(saved))).toEqual(saved);
	expect(parseFilters(JSON.stringify({ ...saved, step: 33, xBps: 'x', period: '24h', minUsd: -1 }))).toEqual({
		...DEFAULT_FILTERS,
		market: 1,
		step: 2,
	});
	for (const broken of [null, 'null', '{', '[]']) expect(parseFilters(broken)).toEqual(DEFAULT_FILTERS);
});

it('reads the minimum size', () => {
	expect(['250', ' 1,5 ', '', '0', 'abc', '-5'].map(parseMinSize)).toEqual([
		250_000,
		1500,
		0,
		0,
		undefined,
		undefined,
	]);
});
