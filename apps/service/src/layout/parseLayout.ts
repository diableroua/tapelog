import { LAYOUT_VERSION, type Layout, type LayoutNode } from '@tapelog/contracts';

const MAX_WINDOWS = 64;
const MAX_DEPTH = 8;
const MAX_ID = 64;

const isId = (value: unknown): value is string =>
	typeof value === 'string' && value.length > 0 && value.length <= MAX_ID;

/** The layout in `value`, rebuilt from known fields only; null when anything in it has a wrong shape. */
export function parseLayout(value: unknown): Layout | null {
	if (typeof value !== 'object' || value === null) return null;
	const { version, root, closed } = value as Record<string, unknown>;
	if (version !== LAYOUT_VERSION || !Array.isArray(closed) || closed.length > MAX_WINDOWS) return null;
	if (!closed.every(isId)) return null;
	const ids = new Set<string>();
	const nodeOf = (node: unknown, depth: number): LayoutNode | null => {
		if (isId(node)) {
			if (ids.has(node) || ids.size === MAX_WINDOWS) return null;
			ids.add(node);
			return node;
		}
		if (typeof node !== 'object' || node === null || depth === MAX_DEPTH) return null;
		const { dir, children, sizes } = node as Record<string, unknown>;
		if (dir !== 'row' && dir !== 'column') return null;
		if (!Array.isArray(children) || !Array.isArray(sizes) || !children.length) return null;
		if (sizes.length !== children.length) return null;
		if (!sizes.every((size) => typeof size === 'number' && Number.isFinite(size) && size > 0)) return null;
		const parsed = children.map((child) => nodeOf(child, depth + 1));
		return parsed.every((child) => child !== null) ? { dir, children: parsed, sizes: [...sizes] } : null;
	};
	if (root === null) return { version, root: null, closed: [...closed] };
	const parsed = nodeOf(root, 0);
	return parsed === null ? null : { version, root: parsed, closed: [...closed] };
}
