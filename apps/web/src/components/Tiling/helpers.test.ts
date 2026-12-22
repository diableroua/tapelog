import { describe, expect, it } from 'vitest';
import {
	dropAt,
	insertWindow,
	keepWindows,
	leavesOf,
	moveWindow,
	normalize,
	previewOf,
	removeWindow,
	resizeSplit,
	swapWindows,
} from './helpers';
import type { TileNode } from './types';

const row = (children: TileNode[], sizes: number[]): TileNode => ({ dir: 'row', children, sizes });
const column = (children: TileNode[], sizes: number[]): TileNode => ({ dir: 'column', children, sizes });
/** a | (b over c) */
const tree = row(['a', column(['b', 'c'], [0.5, 0.5])], [0.5, 0.5]);

describe('normalize', () => {
	it('keeps a valid tree', () => {
		expect(normalize(tree)).toEqual(tree);
		expect(normalize('a')).toBe('a');
	});

	it('repairs a broken one', () => {
		expect(normalize(null)).toBeNull();
		expect(normalize(7)).toBeNull();
		expect(normalize({ dir: 'diagonal', children: ['a', 'b'], sizes: [1, 1] })).toBeNull();
		expect(normalize({ dir: 'row', children: [], sizes: [] })).toBeNull();
		// Sizes add up to 1; a bad or missing size gets the average of the valid ones.
		expect(normalize({ dir: 'row', children: ['a', 'b', 'c'], sizes: [1, -1] })).toEqual(
			row(['a', 'b', 'c'], [1 / 3, 1 / 3, 1 / 3]),
		);
		expect(normalize({ dir: 'row', children: ['a', 'b'], sizes: [3, 1] })).toEqual(row(['a', 'b'], [0.75, 0.25]));
		// Empty and repeated ids go, a split of one window becomes the window.
		expect(normalize({ dir: 'row', children: ['a', '', 'a', 5, { dir: 'column' }], sizes: [1, 1, 1, 1, 1] })).toBe(
			'a',
		);
		expect(normalize(row([row(['a', 'b'], [0.5, 0.5]), 'a'], [0.5, 0.5]))).toEqual(row(['a', 'b'], [0.5, 0.5]));
	});

	it('merges a split into its parent of the same direction', () => {
		expect(normalize(row([row(['a', 'b'], [0.5, 0.5]), 'c'], [0.5, 0.5]))).toEqual(
			row(['a', 'b', 'c'], [0.25, 0.25, 0.5]),
		);
	});
});

it('lists windows in order', () => {
	expect(leavesOf(tree)).toEqual(['a', 'b', 'c']);
	expect(leavesOf(null)).toEqual([]);
});

it('removes windows and gives their space to the neighbours', () => {
	expect(removeWindow(tree, 'b')).toEqual(row(['a', 'c'], [0.5, 0.5]));
	expect(removeWindow(row(['a', 'b', 'c'], [0.5, 0.25, 0.25]), 'a')).toEqual(row(['b', 'c'], [0.5, 0.5]));
	expect(removeWindow('a', 'a')).toBeNull();
	expect(keepWindows(tree, (id) => id === 'c')).toBe('c');
	expect(removeWindow(tree, 'x')).toEqual(tree);
});

describe('insertWindow', () => {
	it('splits the target at an edge', () => {
		expect(insertWindow('a', 'b', 'a', 'top')).toEqual(column(['b', 'a'], [0.5, 0.5]));
		expect(insertWindow(tree, 'd', 'a', 'bottom', 0.25)).toEqual(
			row([column(['a', 'd'], [0.75, 0.25]), column(['b', 'c'], [0.5, 0.5])], [0.5, 0.5]),
		);
	});

	it('joins the split of the same direction, taking only from the target', () => {
		expect(insertWindow(tree, 'd', 'a', 'left')).toEqual(
			row(['d', 'a', column(['b', 'c'], [0.5, 0.5])], [0.25, 0.25, 0.5]),
		);
		expect(insertWindow(tree, 'd', 'c', 'top')).toEqual(
			row(['a', column(['b', 'd', 'c'], [0.5, 0.25, 0.25])], [0.5, 0.5]),
		);
	});

	it('puts a window at an edge of the whole tree, or alone', () => {
		expect(insertWindow(tree, 'd', null, 'right', 0.2)).toEqual(
			row(['a', column(['b', 'c'], [0.5, 0.5]), 'd'], [0.4, 0.4, 0.2]),
		);
		expect(insertWindow(tree, 'd', null, 'top', 0.2)).toEqual(column(['d', tree], [0.2, 0.8]));
		expect(insertWindow(null, 'a', null, 'top')).toBe('a');
	});
});

it('swaps two windows', () => {
	expect(swapWindows(tree, 'a', 'c')).toEqual(row(['c', column(['b', 'a'], [0.5, 0.5])], [0.5, 0.5]));
});

describe('moveWindow', () => {
	it('swaps on the centre and splits on an edge', () => {
		expect(moveWindow(tree, 'a', 'b', 'centre')).toEqual(swapWindows(tree, 'a', 'b'));
		expect(moveWindow(tree, 'a', 'c', 'bottom')).toEqual(column(['b', 'c', 'a'], [0.5, 0.25, 0.25]));
		expect(moveWindow(tree, 'b', 'a', 'left')).toEqual(row(['b', 'a', 'c'], [0.25, 0.25, 0.5]));
	});

	it('does nothing when dropped on itself', () => {
		expect(moveWindow(tree, 'a', 'a', 'left')).toBe(tree);
	});
});

it('resizes the split at a path', () => {
	expect(resizeSplit(tree, [], [0.3, 0.7])).toEqual(row(['a', column(['b', 'c'], [0.5, 0.5])], [0.3, 0.7]));
	expect(resizeSplit(tree, [1], [1, 3])).toEqual(row(['a', column(['b', 'c'], [0.25, 0.75])], [0.5, 0.5]));
	expect(resizeSplit('a', [], [1])).toBe('a');
});

describe('dropping', () => {
	const box = { left: 100, top: 0, width: 100, height: 200 };

	it('takes the middle for a swap and the nearest edge for a split', () => {
		expect(dropAt(150, 100, box)).toBe('centre');
		expect(dropAt(105, 100, box)).toBe('left');
		expect(dropAt(195, 100, box)).toBe('right');
		expect(dropAt(150, 10, box)).toBe('top');
		expect(dropAt(110, 195, box)).toBe('bottom');
	});

	it('previews the half the window will take', () => {
		expect(previewOf(box, 'right')).toEqual({ left: 150, top: 0, width: 50, height: 200 });
		expect(previewOf(box, 'bottom')).toEqual({ left: 100, top: 100, width: 100, height: 100 });
		expect(previewOf(box, 'centre')).toEqual(box);
	});
});
