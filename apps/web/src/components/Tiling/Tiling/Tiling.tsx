import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { dropAt, moveWindow, previewOf, resizeSplit } from '../helpers';
import { TileTree } from '../TileTree';
import type { Box, Drop, TileNode, TileWindow } from '../types';
import styles from './Tiling.module.css';

/** How far the pointer moves on a title bar before it drags the window, px. */
const DRAG_PX = 5;
/** Controls on a title bar are used, not dragged. */
const CONTROLS = 'button, input, select, textarea, label, a';

type Props = {
	root: TileNode | null;
	windows: Record<string, TileWindow>;
	onChange: (root: TileNode | null) => void;
	onClose: (id: string) => void;
	/** Shown when no window is open. */
	empty: ComponentChildren;
};

type Target = { id: string; drop: Drop; preview: Box };

const boxOf = (element: Element, origin: DOMRect): Box => {
	const { left, top, width, height } = element.getBoundingClientRect();
	return { left: left - origin.left, top: top - origin.top, width, height };
};

/**
 * Windows that share the space without overlapping. A window dragged by its title bar onto another lands at that
 * window's edge, or swaps with it in the middle; splitters between windows resize them.
 */
export function Tiling({ root, windows, onChange, onClose, empty }: Props) {
	const area = useRef<HTMLDivElement>(null);
	const [dragged, setDragged] = useState<string | null>(null);
	const [target, setTarget] = useState<Target | null>(null);
	const latest = useRef({ root, onChange });
	latest.current = { root, onChange };

	const grab = (id: string, down: PointerEvent) => {
		if (down.button !== 0 || (down.target as Element).closest(CONTROLS)) return;
		let isDragging = false;
		let over: Target | null = null;
		const move = (moved: PointerEvent) => {
			if (!isDragging && Math.hypot(moved.clientX - down.clientX, moved.clientY - down.clientY) < DRAG_PX) return;
			isDragging = true;
			setDragged(id);
			const origin = area.current!.getBoundingClientRect();
			const tile = document.elementFromPoint(moved.clientX, moved.clientY)?.closest<HTMLElement>('[data-tile]');
			const other = tile?.dataset.tile;
			if (!tile || !other || other === id || !area.current!.contains(tile)) over = null;
			else {
				const box = boxOf(tile, origin);
				const drop = dropAt(moved.clientX - origin.left, moved.clientY - origin.top, box);
				if (over?.id !== other || over.drop !== drop) over = { id: other, drop, preview: previewOf(box, drop) };
			}
			setTarget(over);
		};
		const end = (event: Event) => {
			removeEventListener('pointermove', move);
			removeEventListener('pointerup', end);
			removeEventListener('pointercancel', end);
			removeEventListener('keydown', cancel);
			setDragged(null);
			setTarget(null);
			if (event.type === 'pointerup' && over) {
				const { root, onChange } = latest.current;
				onChange(moveWindow(root, id, over.id, over.drop));
			}
		};
		const cancel = (event: KeyboardEvent) => event.key === 'Escape' && end(event);
		addEventListener('pointermove', move);
		addEventListener('pointerup', end);
		addEventListener('pointercancel', end);
		addEventListener('keydown', cancel);
	};

	return (
		<div ref={area} class={`${styles.tiling} ${dragged ? styles.dragging : ''}`}>
			{root === null ? (
				<p class={`${styles.empty} dim`}>{empty}</p>
			) : (
				<TileTree
					node={root}
					path={[]}
					windows={windows}
					onGrab={grab}
					onClose={onClose}
					onResize={(path, sizes) => onChange(resizeSplit(root, path, sizes))}
				/>
			)}
			{target && (
				<div
					class={styles.preview}
					style={{
						left: `${target.preview.left}px`,
						top: `${target.preview.top}px`,
						width: `${target.preview.width}px`,
						height: `${target.preview.height}px`,
					}}
				/>
			)}
		</div>
	);
}
