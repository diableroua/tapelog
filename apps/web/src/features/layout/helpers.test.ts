import { describe, expect, it } from 'vitest';
import { leavesOf, removeWindow, type TileNode } from '../../components';
import { arrange, defaultLayout, repairLayout, tapeWindow } from './helpers';

const [binance, bybit, okx] = ['Binance', 'Bybit', 'OKX'].map(tapeWindow) as [string, string, string];
const fixed = ['filters', 'levels', 'status', 'detail', 'marks'];
const presentWith = (...tapes: string[]) => ['filters', 'levels', ...tapes, 'status', 'detail', 'marks'];

it('puts filters on top, levels over the tapes and the rest on the right', () => {
	const root = defaultLayout([binance, bybit]);
	expect(root).toMatchObject({
		dir: 'column',
		children: [
			'filters',
			{
				dir: 'row',
				children: [
					{ dir: 'column', children: ['levels', { dir: 'row', children: [binance, bybit] }] },
					{ dir: 'column', children: ['status', 'detail', 'marks'] },
				],
			},
		],
	});
	expect(leavesOf(defaultLayout([]))).toEqual(fixed);
});

describe('repairLayout', () => {
	it('drops unknown windows and closed ones that are open', () => {
		const root: TileNode = { dir: 'row', children: ['levels', 'chart', binance], sizes: [1, 1, 2] };
		expect(repairLayout({ version: 1, root, closed: ['marks', 'marks', 'levels', 'news'] })).toEqual({
			root: { dir: 'row', children: ['levels', binance], sizes: [1 / 3, 2 / 3] },
			closed: ['marks'],
		});
	});

	it('has nothing to repair without a layout', () => {
		expect(repairLayout(null)).toBeNull();
	});
});

describe('arrange', () => {
	const root = defaultLayout([binance, bybit]);

	it('keeps a complete layout as it is', () => {
		expect(arrange(root, [], presentWith(binance, bybit))).toEqual(root);
	});

	it('hides the tape of a hidden column and leaves closed windows closed', () => {
		const shown = arrange(removeWindow(root, 'marks'), ['marks'], presentWith(bybit));
		expect(leavesOf(shown)).toEqual(['filters', 'levels', bybit, 'status', 'detail']);
	});

	it('puts a new tape beside the tapes in the order of the columns', () => {
		expect(leavesOf(arrange(root, [], presentWith(binance, okx, bybit)))).toEqual(
			leavesOf(defaultLayout([binance, okx, bybit])),
		);
		const first = arrange(root, [], presentWith(okx, binance, bybit));
		expect(leavesOf(first)).toEqual(leavesOf(defaultLayout([okx, binance, bybit])));
	});

	it('puts a tape under the levels when it is the only one', () => {
		const shown = arrange(defaultLayout([]), [], presentWith(okx));
		expect(leavesOf(shown)).toEqual(leavesOf(defaultLayout([okx])));
	});

	it('gives a reopened window its default neighbours', () => {
		const without = removeWindow(root, 'detail');
		expect(leavesOf(arrange(without, ['detail'], presentWith(binance, bybit)))).not.toContain('detail');
		expect(leavesOf(arrange(without, [], presentWith(binance, bybit)))).toEqual(leavesOf(root));
		const noFilters = removeWindow(root, 'filters');
		expect(arrange(noFilters, [], presentWith(binance, bybit))).toMatchObject({
			dir: 'column',
			children: ['filters', { dir: 'row' }],
		});
	});

	it('places windows when all were closed', () => {
		expect(arrange(null, [], ['levels'])).toBe('levels');
		expect(arrange(null, fixed, presentWith())).toBeNull();
		expect(arrange(null, [], [binance, 'levels'])).toEqual({
			dir: 'column',
			children: ['levels', binance],
			sizes: [0.6, 0.4],
		});
	});
});
