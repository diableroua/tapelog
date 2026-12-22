import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { LAYOUT_VERSION, request, type Layout } from '../../api';
import { leavesOf, removeWindow, type TileNode } from '../../components';
import { SAVE_MS } from './constants';
import { arrange, defaultLayout, isTape, repairLayout } from './helpers';

type Saved = Pick<Layout, 'root' | 'closed'>;

/**
 * The window layout kept by the service: loaded once, saved a moment after each change. Without a saved one, or
 * when it cannot be read, the default. `present` lists the windows the screen has now, in its order.
 */
export function useLayout(present: string[]) {
	/** Undefined while loading, null for the default. */
	const [saved, setSaved] = useState<Saved | null | undefined>(undefined);
	const isChanged = useRef(false);
	useEffect(() => {
		request<Layout | null>('layout')
			.then((layout) => setSaved((old) => (old === undefined ? repairLayout(layout) : old)))
			.catch(() => setSaved((old) => (old === undefined ? null : old)));
	}, []);
	useEffect(() => {
		if (!isChanged.current || !saved) return;
		const timer = setTimeout(() => {
			const layout: Layout = { version: LAYOUT_VERSION, ...saved };
			request('layout', {}, 'PUT', undefined, layout).catch((error) => console.warn('Layout not saved:', error));
		}, SAVE_MS);
		return () => clearTimeout(timer);
	}, [saved]);

	const key = present.join('\n');
	const closed = saved?.closed ?? [];
	const root = useMemo(
		() => arrange(saved ? saved.root : defaultLayout(present.filter(isTape)), closed, present),
		[saved, key],
	);
	const save = (next: Saved) => {
		isChanged.current = true;
		setSaved(next);
	};
	const shown = leavesOf(root);
	return {
		isLoading: saved === undefined,
		root,
		isOpen: (id: string) => shown.includes(id),
		change: (next: TileNode | null) => save({ root: next, closed }),
		close: (id: string) => save({ root: removeWindow(root, id), closed: [...closed, id] }),
		/** The window takes its default place. */
		open: (id: string) => save({ root, closed: closed.filter((other) => other !== id) }),
		reset: () => save({ root: defaultLayout(present.filter(isTape)), closed: [] }),
	};
}
