import { expect, it } from 'vitest';
import type { Market } from '../../api';
import { DEFAULT_FILTERS } from './constants';
import { parseFilters, parseMinSize, switchMarket } from './helpers';

const btc = { id: 0, steps: [10, 20, 50, 100, 200] } as Market;
const eth = { id: 1, steps: [0.5, 1, 2, 5, 10] } as Market;
const markets = [btc, eth];

it('keeps valid saved filters and replaces the rest', () => {
	const saved = {
		...DEFAULT_FILTERS,
		market: 1,
		step: 5,
		period: { name: 'custom', from: 1, to: 2 },
		minUsd: 250_000,
		others: { 0: { step: 100, minUsd: 0 } },
	};
	expect(parseFilters(JSON.stringify(saved), markets)).toEqual(saved);
	const broken = { ...saved, step: 33, xBps: 'x', period: '24h', minUsd: -1, others: 3 };
	expect(parseFilters(JSON.stringify(broken), markets)).toEqual({
		...DEFAULT_FILTERS,
		market: 1,
		step: 2,
		minUsd: 0,
	});
	for (const text of [null, 'null', '{', '[]']) expect(parseFilters(text, markets)).toEqual(DEFAULT_FILTERS);
});

it('does not apply filters of a market that is no longer recorded to another one', () => {
	const saved = JSON.stringify({ ...DEFAULT_FILTERS, market: 7, step: 100, minUsd: 5 });
	expect(parseFilters(saved, markets)).toEqual(DEFAULT_FILTERS);
});

it('remembers step and minimum size of every market', () => {
	const start = { ...DEFAULT_FILTERS, step: 100 };
	const first = { ...start, ...switchMarket(start, eth) };
	expect(first).toMatchObject({ market: 1, step: 2, minUsd: 0 });
	const back = { ...first, ...switchMarket({ ...first, step: 5 }, btc) };
	expect(back).toMatchObject({ market: 0, step: 100, minUsd: 100_000 });
	expect(switchMarket(back, eth)).toMatchObject({ market: 1, step: 5, minUsd: 0 });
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
