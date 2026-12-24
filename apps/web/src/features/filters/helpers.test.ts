import { expect, it } from 'vitest';
import type { Market } from '../../api';
import { DEFAULT_FILTERS } from './constants';
import { chosenKey, minUsdOf, parseFilters, parseMinSize, stepOf, stepOptions, toLocalInput } from './helpers';

const market = (id: number, exchange: string, base: string, steps: number[]) =>
	({ id, exchange, type: 'usdm', base, steps }) as Market;
const btc = market(0, 'Binance', 'BTC', [10, 20, 50, 100, 200]);
const eth = market(1, 'Binance', 'ETH', [0.5, 1, 2, 5, 10]);
const markets = [btc, eth];
const ethView = { type: 'usdm', base: 'ETH', hidden: ['Bybit'], chosen: { 'Binance:usdm:ETH': 1 } };

it('keeps valid saved filters and replaces the rest', () => {
	const saved = {
		...DEFAULT_FILTERS,
		view: ethView,
		period: { name: 'custom', from: 1, to: 2 },
		markets: { 1: { step: 5, minUsd: 250_000 } },
		labels: false,
	};
	expect(parseFilters(JSON.stringify(saved), markets)).toEqual(saved);
	const broken = {
		view: { type: 'margin', base: 'ETH', hidden: ['OKX', 3], chosen: { a: 1, b: 'x' } },
		xBps: 'x',
		period: '24h',
		markets: 3,
		labels: 'no',
	};
	expect(parseFilters(JSON.stringify(broken), markets)).toEqual({
		...DEFAULT_FILTERS,
		view: { type: 'usdm', base: 'BTC', hidden: ['OKX'], chosen: { a: 1 } },
	});
	const first = { type: 'usdm', base: 'BTC', hidden: [], chosen: {} };
	// Labels are off unless the user turned them on
	const { labels: _, ...withoutLabels } = { ...saved, labels: true };
	expect(parseFilters(JSON.stringify(withoutLabels), markets).labels).toBe(false);
	expect(parseFilters(JSON.stringify({ ...saved, labels: true }), markets).labels).toBe(true);
	for (const text of [null, 'null', '{', '[]'])
		expect(parseFilters(text, markets)).toEqual({ ...DEFAULT_FILTERS, view: first });
});

it('converts filters saved for one market into the view of its coin', () => {
	const old = { market: 1, step: 5, minUsd: 9000, others: { 0: { step: 100, minUsd: 0 } }, xBps: 40 };
	expect(parseFilters(JSON.stringify(old), markets)).toEqual({
		...DEFAULT_FILTERS,
		view: { type: 'usdm', base: 'ETH', hidden: [], chosen: { 'Binance:usdm:ETH': 1 } },
		markets: { 0: { step: 100, minUsd: 0 }, 1: { step: 5, minUsd: 9000 } },
		xBps: 40,
	});
	const stopped = parseFilters(JSON.stringify({ ...old, market: 7 }), markets);
	expect(stopped.view).toEqual({ type: 'usdm', base: 'BTC', hidden: [], chosen: {} });
	expect(stopped.markets).toEqual(old.others);
});

it('offers the steps all shown markets have', () => {
	const bybit = market(2, 'Bybit', 'BTC', [20, 50, 100, 200, 500]);
	const hyper = market(3, 'Hyperliquid', 'BTC', [1, 2, 5, 10, 20]);
	expect(stepOptions([btc, bybit])).toEqual([20, 50, 100, 200]);
	expect(stepOptions([btc, bybit, hyper])).toEqual([20]);
	expect(stepOptions([eth, bybit])).toEqual(eth.steps);
	expect(stepOptions([])).toEqual([]);
});

it('keeps the remembered step and size when they are valid', () => {
	expect(stepOf([20, 50, 100, 200], { step: 200 })).toBe(200);
	expect(stepOf([20, 50, 100, 200], { step: 10 })).toBe(100);
	expect(stepOf([20], undefined)).toBe(20);
	expect(
		[{ minUsd: 5 }, { minUsd: -1 }, { minUsd: '5' }, undefined].map((saved) => minUsdOf(saved as never)),
	).toEqual([5, 0, 0, 0]);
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

it('keys the chosen ticker by exchange, type and coin', () => {
	expect(chosenKey(btc)).toBe('Binance:usdm:BTC');
	expect(chosenKey({ exchange: 'Bybit', type: 'spot', base: 'ETH' })).toBe('Bybit:spot:ETH');
});

it('shows a time in the local zone of the machine, whatever it is', () => {
	// Built from local fields, so the expectation holds in any zone, in winter and in summer time.
	for (const [year, month, day, hours, minutes] of [
		[2025, 0, 15, 3, 7],
		[2025, 6, 15, 23, 59],
	] as const) {
		const ts = new Date(year, month, day, hours, minutes, 42).getTime();
		const pad = (value: number) => String(value).padStart(2, '0');
		const expected = `${year}-${pad(month + 1)}-${pad(day)}T${pad(hours)}:${pad(minutes)}`;
		expect(toLocalInput(ts)).toBe(expected);
	}
});
