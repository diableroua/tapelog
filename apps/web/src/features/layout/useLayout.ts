import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { LAYOUT_VERSION, request, type Layout } from '../../api';
import { leavesOf, removeWindow, type TileNode } from '../../components';
import { RETRY_MS, SAVE_MS } from './constants';
import { arrange, defaultLayout, isTape, repairLayout } from './helpers';

type Saved = Pick<Layout, 'root' | 'closed'>;

const put = (saved: Saved, keepalive = false) =>
	request('layout', {}, 'PUT', undefined, { body: { version: LAYOUT_VERSION, ...saved }, keepalive });

/**
 * The window layout kept by the service, saved a moment after each change. Until the service has answered, the
 * default is shown and nothing can change it, so the saved layout is never written over. `present` lists the
 * windows the screen has now, in its order; the layout also keeps the places of the others.
 */
export function useLayout(present: string[]) {
	/** Undefined until the service answers, null for the default. */
	const [saved, setSaved] = useState<Saved | null | undefined>(undefined);
	const [isFailed, setFailed] = useState(false);
	const [saveError, setSaveError] = useState<string | null>(null);
	const pending = useRef<Saved | null>(null);

	useEffect(() => {
		let timer: ReturnType<typeof setTimeout>;
		const load = () =>
			request<Layout | null>('layout')
				.then((layout) => {
					setFailed(false);
					setSaved(repairLayout(layout));
				})
				.catch(() => {
					setFailed(true);
					timer = setTimeout(load, RETRY_MS);
				});
		void load();
		return () => clearTimeout(timer);
	}, []);

	/** Sends the change waiting to be saved, if any. */
	const flush = (keepalive: boolean) => {
		if (!pending.current) return;
		put(pending.current, keepalive).then(
			() => setSaveError(null),
			(error: Error) => setSaveError(error.message),
		);
		pending.current = null;
	};
	useEffect(() => {
		const timer = setTimeout(() => flush(false), SAVE_MS);
		return () => clearTimeout(timer);
	}, [saved]);
	useEffect(() => {
		const onHide = () => flush(true);
		addEventListener('pagehide', onHide);
		return () => {
			removeEventListener('pagehide', onHide);
			flush(true);
		};
	}, []);

	const key = present.join('\n');
	const closed = saved?.closed ?? [];
	const root = useMemo(
		() => arrange(saved ? saved.root : defaultLayout(present.filter(isTape)), closed, present),
		[saved, key],
	);
	const isReady = saved !== undefined;
	const save = (next: Saved) => {
		if (!isReady) return;
		pending.current = next;
		setSaved(next);
	};
	const shown = leavesOf(root).filter((id) => present.includes(id));
	return {
		isReady,
		/** The service could not be asked; it is asked again. */
		isFailed,
		saveError,
		root,
		isOpen: (id: string) => shown.includes(id),
		change: (next: TileNode | null) => save({ root: next, closed }),
		close: (id: string) => save({ root: removeWindow(root, id), closed: [...closed, id] }),
		/** The window takes its default place. */
		open: (id: string) => {
			const rest = closed.filter((other) => other !== id);
			save({ root: arrange(root, rest, present), closed: rest });
		},
		reset: () => save({ root: defaultLayout(present.filter(isTape)), closed: [] }),
	};
}
