import type { Box, Drop, Edge, Splitter, TileNode, TileSplit } from './types';

/** The middle of a window, as a share of its width and height, where a drop swaps the two windows. */
const CENTRE = [0.3, 0.7];

const isSplit = (node: unknown): node is Record<string, unknown> =>
  typeof node === 'object' && node !== null;
const axisOf = (edge: Edge): TileSplit['dir'] =>
  edge === 'left' || edge === 'right' ? 'row' : 'column';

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
  if (
    !isSplit(node) ||
    (node.dir !== 'row' && node.dir !== 'column') ||
    !Array.isArray(node.children)
  )
    return null;
  const { dir } = node;
  const given = Array.isArray(node.sizes) ? node.sizes : [];
  const valid = given.filter(
    (size): size is number => typeof size === 'number' && Number.isFinite(size) && size > 0,
  );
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
function mapLeaves(
  node: TileNode | null,
  change: (id: string) => TileNode | null,
): TileNode | null {
  if (node === null) return null;
  if (typeof node === 'string') return change(node);
  const children = node.children.map((child) => mapLeaves(child, change));
  return normalize({ ...node, children });
}

/** Only the windows that `keep` accepts; the others give their space to their neighbours. */
export const keepWindows = (node: TileNode | null, keep: (id: string) => boolean) =>
  mapLeaves(node, (id) => (keep(id) ? id : null));

export const removeWindow = (node: TileNode | null, id: string) =>
  keepWindows(node, (other) => other !== id);

/**
 * Puts window `id` at an edge of `target`, with `share` of its space. The target is a window, or the smallest part
 * of the tree that holds all the windows listed (neighbours in a split with others count as one part), or the
 * whole tree when it is null or not found.
 */
export function insertWindow(
  node: TileNode | null,
  id: string,
  target: string | string[] | null,
  edge: Edge,
  share = 0.5,
): TileNode | null {
  if (node === null) return id;
  const isFirst = edge === 'left' || edge === 'top';
  const place = (other: TileNode) =>
    normalize({
      dir: axisOf(edge),
      children: isFirst ? [id, other] : [other, id],
      sizes: isFirst ? [share, 1 - share] : [1 - share, share],
    });
  const targets = typeof target === 'string' ? [target] : (target ?? []);
  const holdsAll = (other: TileNode) => targets.every((each) => leavesOf(other).includes(each));
  const visit = (other: TileNode): TileNode | null => {
    if (typeof other === 'string') return place(other);
    const index = other.children.findIndex(holdsAll);
    if (index >= 0)
      return normalize({
        ...other,
        children: other.children.map((child, i) => (i === index ? visit(child) : child)),
      });
    // The targets are side by side in this split among others: they are joined into one part first.
    const holding = other.children.flatMap((child, i) =>
      leavesOf(child).some((leaf) => targets.includes(leaf)) ? [i] : [],
    );
    const first = holding[0]!;
    const end = first + holding.length;
    if (holding.length === other.children.length || holding.at(-1) !== end - 1) return place(other);
    const run = {
      dir: other.dir,
      children: other.children.slice(first, end),
      sizes: other.sizes.slice(first, end),
    };
    return normalize({
      ...other,
      children: [...other.children.slice(0, first), place(run), ...other.children.slice(end)],
      sizes: [
        ...other.sizes.slice(0, first),
        run.sizes.reduce((sum, size) => sum + size, 0),
        ...other.sizes.slice(end),
      ],
    });
  };
  return targets.length && holdsAll(node) ? visit(node) : place(node);
}

export const swapWindows = (node: TileNode | null, a: string, b: string) =>
  mapLeaves(node, (id) => {
    if (id === a) return b;
    return id === b ? a : id;
  });

/** Moves window `id` onto `target` as `drop` says. */
export function moveWindow(node: TileNode | null, id: string, target: string, drop: Drop) {
  if (id === target) return node;
  if (drop === 'centre') return swapWindows(node, id, target);
  return insertWindow(removeWindow(node, id), id, target, drop);
}

/** New sizes of the split at `path`: child indexes from the root. */
export function resizeSplit(
  node: TileNode | null,
  path: number[],
  sizes: number[],
): TileNode | null {
  if (node === null || typeof node === 'string') return node;
  if (!path.length) return normalize({ ...node, sizes });
  const [index, ...rest] = path as [number, ...number[]];
  const children = node.children.map((child, i) =>
    i === index ? resizeSplit(child, rest, sizes) : child,
  );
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

/**
 * Boxes of the windows that `isShown` accepts, and of the splitters between them, in an area of `width` × `height`
 * with `gap` between windows. Windows not shown take no space but keep their place in the tree.
 */
export function boxesOf(
  root: TileNode | null,
  width: number,
  height: number,
  gap: number,
  isShown: (id: string) => boolean = () => true,
) {
  const windows: Record<string, Box> = {};
  const splitters: Splitter[] = [];
  const hasShown = (node: TileNode) => leavesOf(node).some(isShown);
  const place = (node: TileNode, path: number[], box: Box) => {
    if (typeof node === 'string') {
      if (isShown(node)) windows[node] = box;
      return;
    }
    const shown = node.children.flatMap((child, i) => (hasShown(child) ? [i] : []));
    const isRow = node.dir === 'row';
    const length = Math.max(0, (isRow ? box.width : box.height) - gap * (shown.length - 1));
    const unit = length / shown.reduce((sum, i) => sum + node.sizes[i]!, 0);
    let at = isRow ? box.left : box.top;
    shown.forEach((i, k) => {
      const size = Math.max(0, node.sizes[i]! * unit);
      const part = isRow ? { ...box, left: at, width: size } : { ...box, top: at, height: size };
      place(node.children[i]!, [...path, i], part);
      at += size;
      const next = shown[k + 1];
      if (next === undefined) return;
      const line = isRow ? { ...box, left: at, width: gap } : { ...box, top: at, height: gap };
      splitters.push({
        path,
        dir: node.dir,
        before: i,
        after: next,
        sizes: node.sizes,
        unit,
        box: line,
        sides: [
          leavesOf(node.children[i]!).filter(isShown),
          leavesOf(node.children[next]!).filter(isShown),
        ],
      });
      at += gap;
    });
  };
  if (root !== null && hasShown(root)) place(root, [], { left: 0, top: 0, width, height });
  return { windows, splitters };
}

const PROBE_PX = 10_000;

/**
 * The boxes of `boxesOf` as CSS that fits an area of any size, for a page drawn before the area can be measured. Every
 * edge moves evenly with the size of the area, so two sizes give its share and the part made of gaps.
 */
export function fluidBoxesOf(
  root: TileNode | null,
  gap: number,
  isShown?: (id: string) => boolean,
) {
  const at = (size: number) => boxesOf(root, size, size, gap, isShown).windows;
  const near = at(PROBE_PX);
  const far = at(2 * PROBE_PX);
  const css = (id: string, name: keyof Box) => {
    const share = (far[id]![name] - near[id]![name]) / PROBE_PX;
    const rest = near[id]![name] - share * PROBE_PX;
    // Fewer digits than the numbers have, and no "-0.00".
    const [percent, px] = [share * 100, rest].map((value) => Number(value.toFixed(3)) + 0);
    return `calc(${percent}% + ${px}px)`;
  };
  const styles: Record<string, Record<keyof Box, string>> = {};
  for (const id of Object.keys(near))
    styles[id] = {
      left: css(id, 'left'),
      top: css(id, 'top'),
      width: css(id, 'width'),
      height: css(id, 'height'),
    };
  return styles;
}

/** Sizes of a split after its splitter moved by `px`; neither side gets smaller than `minPx`. */
export function dragSizes(splitter: Splitter, px: number, minPx: number): number[] {
  const { before, after, sizes, unit } = splitter;
  const pair = sizes[before]! + sizes[after]!;
  const min = Math.min(minPx / unit, pair / 2);
  const first = Math.min(pair - min, Math.max(min, sizes[before]! + px / unit));
  return sizes.map((size, i) => {
    if (i === before) return first;
    return i === after ? pair - first : size;
  });
}
