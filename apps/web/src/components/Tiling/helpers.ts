import type { Box, Drop, Edge, TileNode, TileSplit } from './types';

/** The middle of a window, as a share of its width and height, where a drop swaps the two windows. */
const CENTRE = [0.3, 0.7];

const isSplit = (node: unknown): node is Record<string, unknown> => typeof node === 'object' && node !== null;
const axisOf = (edge: Edge): TileSplit['dir'] => (edge === 'left' || edge === 'right' ? 'row' : 'column');

/** Window ids from left to right and top to bottom. */
export function leavesOf(node: TileNode | null): string[] {
	if (node === null) return [];
	return typeof node === 'string' ? [node] : node.children.flatMap(leavesOf);
}

/**
 * A valid tree from anything: drops empty and repeated ids and broken splits, gives missing or bad sizes an
 * average share, merges a split into its parent of the same direction, replaces a split of one window by that
 * window. Sizes of each split add up to 1. Null when no window is left.
 */
export function normalize(node: unknown, seen = new Set<string>()): TileNode | null {
	if (typeof node === 'string') {
		if (!node || seen.has(node)) return null;
		seen.add(node);
		return node;
	}
	if (!isSplit(node) || (node.dir !== 'row' && node.dir !== 'column') || !Array.isArray(node.children)) return null;
	const dir = node.dir;
	const given = Array.isArray(node.sizes) ? node.sizes : [];
	const valid = given.filter((size): size is number => typeof size === 'number' && Number.isFinite(size) && size > 0);
	const average = valid.length ? valid.reduce((sum, size) => sum + size, 0) / valid.length : 1;
	const children: TileNode[] = [];
	const sizes: number[] = [];
	node.children.forEach((child: unknown, i: number) => {
		const kept = normalize(child, seen);
		if (kept === null) return;
		const size = valid.includes(given[i]) ? (given[i] as number) : average;
		if (typeof kept !== 'string' && kept.dir === dir) {
			children.push(...kept.children);
			sizes.push(...kept.sizes.map((share) => share * size));
		} else {
			children.push(kept);
			sizes.push(size);
		}
	});
	if (children.length <= 1) return children[0] ?? null;
	const total = sizes.reduce((sum, size) => sum + size, 0);
	return { dir, children, sizes: sizes.map((size) => size / total) };
}

/** Changes every window by `change`: null removes it. */
function mapLeaves(node: TileNode | null, change: (id: string) => TileNode | null): TileNode | null {
	if (node === null) return null;
	if (typeof node === 'string') return change(node);
	const children = node.children.map((child) => mapLeaves(child, change));
	return normalize({ ...node, children });
}

/** Only the windows that `keep` accepts; the others give their space to their neighbours. */
export const keepWindows = (node: TileNode | null, keep: (id: string) => boolean) =>
	mapLeaves(node, (id) => (keep(id) ? id : null));

export const removeWindow = (node: TileNode | null, id: string) => keepWindows(node, (other) => other !== id);

/** Puts window `id` at an edge of `target`, or of the whole tree when `target` is null, with `share` of its space. */
export function insertWindow(
	node: TileNode | null,
	id: string,
	target: string | null,
	edge: Edge,
	share = 0.5,
): TileNode | null {
	const place = (other: TileNode): TileNode | null => {
		const isFirst = edge === 'left' || edge === 'top';
		return normalize({
			dir: axisOf(edge),
			children: isFirst ? [id, other] : [other, id],
			sizes: isFirst ? [share, 1 - share] : [1 - share, share],
		});
	};
	if (node === null) return id;
	if (target === null) return place(node);
	return mapLeaves(node, (leaf) => (leaf === target ? place(leaf) : leaf));
}

export const swapWindows = (node: TileNode | null, a: string, b: string) =>
	mapLeaves(node, (id) => (id === a ? b : id === b ? a : id));

/** Moves window `id` onto `target` as `drop` says. */
export function moveWindow(node: TileNode | null, id: string, target: string, drop: Drop) {
	if (id === target) return node;
	if (drop === 'centre') return swapWindows(node, id, target);
	return insertWindow(removeWindow(node, id), id, target, drop);
}

/** New sizes of the split at `path`: child indexes from the root. */
export function resizeSplit(node: TileNode | null, path: number[], sizes: number[]): TileNode | null {
	if (node === null || typeof node === 'string') return node;
	if (!path.length) return normalize({ ...node, sizes });
	const [index, ...rest] = path as [number, ...number[]];
	const children = node.children.map((child, i) => (i === index ? resizeSplit(child, rest, sizes) : child));
	return normalize({ ...node, children });
}

/** Where a window dragged to (x, y) over `box` lands: the middle swaps, elsewhere the nearest edge. */
export function dropAt(x: number, y: number, box: Box): Drop {
	const fx = (x - box.left) / box.width;
	const fy = (y - box.top) / box.height;
	const [low, high] = CENTRE as [number, number];
	if (fx >= low && fx <= high && fy >= low && fy <= high) return 'centre';
	const distances: [Edge, number][] = [
		['left', fx],
		['right', 1 - fx],
		['top', fy],
		['bottom', 1 - fy],
	];
	return distances.reduce((best, next) => (next[1] < best[1] ? next : best))[0];
}

/** The part of `box` that a drop takes. */
export function previewOf(box: Box, drop: Drop): Box {
	const { left, top, width, height } = box;
	if (drop === 'left') return { left, top, width: width / 2, height };
	if (drop === 'right') return { left: left + width / 2, top, width: width / 2, height };
	if (drop === 'top') return { left, top, width, height: height / 2 };
	if (drop === 'bottom') return { left, top: top + height / 2, width, height: height / 2 };
	return box;
}
