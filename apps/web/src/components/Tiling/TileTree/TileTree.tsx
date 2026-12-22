import { TileFrame } from '../TileFrame';
import type { TileNode, TileWindow } from '../types';
import styles from './TileTree.module.css';

/** The smallest a window can be made by a splitter, px. */
const MIN_PX = 60;

type Props = {
	node: TileNode;
	/** Child indexes from the root. */
	path: number[];
	windows: Record<string, TileWindow>;
	onGrab: (id: string, event: PointerEvent) => void;
	onClose: (id: string) => void;
	onResize: (path: number[], sizes: number[]) => void;
};

const keyOf = (node: TileNode): string => (typeof node === 'string' ? node : `split:${keyOf(node.children[0]!)}`);

/**
 * Drags the splitter between two cells. While dragging only their styles change, so the windows are not drawn
 * again; the new sizes are reported when the pointer is released.
 */
function dragSplitter(event: PointerEvent, path: number[], index: number, sizes: number[], props: Props) {
	const splitter = event.currentTarget as HTMLElement;
	const split = splitter.parentElement!;
	const [before, after] = [splitter.previousElementSibling, splitter.nextElementSibling] as HTMLElement[];
	const isRow = split.classList.contains(styles.row!);
	const at = (moved: PointerEvent) => (isRow ? moved.clientX : moved.clientY);
	const splitters = (split.children.length - 1) / 2;
	const thickness = isRow ? splitter.offsetWidth : splitter.offsetHeight;
	const length = (isRow ? split.clientWidth : split.clientHeight) - splitters * thickness;
	const start = at(event);
	const pair = sizes[index]! + sizes[index + 1]!;
	const min = Math.min(MIN_PX / length, pair / 2);
	let next = sizes;
	const move = (moved: PointerEvent) => {
		const first = Math.min(pair - min, Math.max(min, sizes[index]! + (at(moved) - start) / length));
		next = sizes.map((size, i) => (i === index ? first : i === index + 1 ? pair - first : size));
		before!.style.flexGrow = String(first);
		after!.style.flexGrow = String(pair - first);
	};
	const end = () => {
		splitter.removeEventListener('pointermove', move);
		splitter.removeEventListener('pointerup', end);
		splitter.removeEventListener('pointercancel', end);
		if (next !== sizes) props.onResize(path, next);
	};
	event.preventDefault();
	splitter.setPointerCapture(event.pointerId);
	splitter.addEventListener('pointermove', move);
	splitter.addEventListener('pointerup', end);
	splitter.addEventListener('pointercancel', end);
}

/** A window, or a split of windows with splitters between them. */
export function TileTree(props: Props) {
	const { node, path, windows, onGrab, onClose } = props;
	if (typeof node === 'string') {
		const tile = windows[node];
		return tile ? (
			<TileFrame id={node} title={tile.title ?? tile.name} onGrab={onGrab} onClose={onClose}>
				{tile.content}
			</TileFrame>
		) : null;
	}
	return (
		<div class={`${styles.split} ${styles[node.dir]}`}>
			{node.children.flatMap((child, i) => [
				i > 0 && (
					<div
						key={`splitter:${keyOf(child)}`}
						class={styles.splitter}
						onPointerDown={(event) => dragSplitter(event, path, i - 1, node.sizes, props)}
					/>
				),
				<div key={keyOf(child)} class={styles.cell} style={{ flex: `${node.sizes[i]} 1 0px` }}>
					<TileTree {...props} node={child} path={[...path, i]} />
				</div>,
			])}
		</div>
	);
}
