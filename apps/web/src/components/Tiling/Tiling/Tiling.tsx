import {
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import {
  boxesOf,
  dragSizes,
  dropAt,
  fluidBoxesOf,
  moveWindow,
  previewOf,
  resizeSplit,
} from '../helpers';
import { TileFrame } from '../TileFrame';
import type { Box, Drop, Splitter, TileNode, TileWindow } from '../types';
import styles from './Tiling.module.css';

/** Space between windows, where the splitters are, px. */
const GAP = 6;
/** The smallest a window can be made by a splitter, px. */
const MIN_PX = 60;
/** How far the pointer moves on a title bar before it drags the window, px. */
const DRAG_PX = 5;
/** Controls on a title bar are used, not dragged. */
const CONTROLS = 'button, input, select, textarea, label, a';

interface Props {
  /** May hold windows missing from `windows`: they take no space but keep their place. */
  root: TileNode | null;
  windows: Record<string, TileWindow>;
  /** Windows can be neither dragged nor resized. */
  isLocked: boolean;
  onChange: (root: TileNode | null) => void;
  onClose: (id: string) => void;
  /** Shown when no window is open. */
  empty: ReactNode;
}

interface Target {
  id: string;
  drop: Drop;
  preview: Box;
}

const px = ({ left, top, width, height }: Box) => ({
  left: `${left}px`,
  top: `${top}px`,
  width: `${width}px`,
  height: `${height}px`,
});

/**
 * Calls `end` on pointerup, pointercancel, a lost pointer capture of `element` (it went away) or Escape, after removing
 * every listener. Only pointerup is done; the others cancel.
 */
function follow(
  element: EventTarget,
  move: (event: PointerEvent) => void,
  end: (isDone: boolean) => void,
) {
  const stop = (event: Event) => {
    if (event instanceof KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault(); // tells other listeners that the drag took the key
    }
    element.removeEventListener('pointermove', move as EventListener);
    element.removeEventListener('pointerup', stop);
    element.removeEventListener('pointercancel', stop);
    element.removeEventListener('lostpointercapture', stop);
    window.removeEventListener('keydown', stop, true);
    end(event.type === 'pointerup');
  };
  element.addEventListener('pointermove', move as EventListener);
  element.addEventListener('pointerup', stop);
  element.addEventListener('pointercancel', stop);
  // The window itself captures nothing, and others' captures must not cancel a window drag.
  if (element !== window) element.addEventListener('lostpointercapture', stop);
  window.addEventListener('keydown', stop, true);
}

/**
 * Windows that share the space without overlapping. A window dragged by its title bar onto another lands at that
 * window's edge, or swaps with it in the middle; splitters between windows resize them. Every window is placed
 * from its box in one flat list, so a change of the layout never mounts a window again.
 */
export function Tiling({ root, windows, isLocked, onChange, onClose, empty }: Props) {
  const area = useRef<HTMLDivElement>(null);
  /** Null until measured: in the page from the server, and for a moment that is never drawn. */
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  /** The layout while a splitter is dragged. */
  const [draft, setDraft] = useState<TileNode | null | undefined>(undefined);
  const [dragged, setDragged] = useState<string | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const latest = useRef({ root, onChange });
  useLayoutEffect(() => {
    latest.current = { root, onChange };
  });

  useLayoutEffect(() => {
    const element = area.current!;
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, []);
  const isShown = (id: string) => Object.hasOwn(windows, id);
  const { width = 0, height = 0 } = size ?? {};
  const boxes = boxesOf(draft === undefined ? root : draft, width, height, GAP, isShown);
  const fluid = size ? null : fluidBoxesOf(root, GAP, isShown);

  const grab = (id: string, down: ReactPointerEvent) => {
    if (isLocked || down.button !== 0 || (down.target as Element).closest(CONTROLS)) return;
    let isDragging = false;
    let over: Target | null = null;
    const move = (moved: PointerEvent) => {
      if (
        !isDragging &&
        Math.hypot(moved.clientX - down.clientX, moved.clientY - down.clientY) < DRAG_PX
      )
        return;
      isDragging = true;
      setDragged(id);
      const origin = area.current!.getBoundingClientRect();
      const x = moved.clientX - origin.left;
      const y = moved.clientY - origin.top;
      const tile = document
        .elementFromPoint(moved.clientX, moved.clientY)
        ?.closest<HTMLElement>('[data-tile]');
      const other = tile?.dataset.tile;
      const box = other === undefined || other === id ? undefined : boxes.windows[other];
      if (!box) over = null;
      else {
        const drop = dropAt(x, y, box);
        if (!over || over.id !== other || over.drop !== drop)
          over = { id: other!, drop, preview: previewOf(box, drop) };
      }
      setTarget(over);
    };
    follow(window, move, (isDone) => {
      setDragged(null);
      setTarget(null);
      const now = latest.current;
      if (isDone && over) now.onChange(moveWindow(now.root, id, over.id, over.drop));
    });
  };

  const resize = (splitter: Splitter, down: ReactPointerEvent) => {
    if (isLocked || down.button !== 0) return;
    const element = down.currentTarget as HTMLElement;
    const at = (event: Pick<PointerEvent, 'clientX' | 'clientY'>) =>
      splitter.dir === 'row' ? event.clientX : event.clientY;
    let { sizes } = splitter;
    down.preventDefault();
    element.setPointerCapture(down.pointerId);
    follow(
      element,
      (moved) => {
        sizes = dragSizes(splitter, at(moved) - at(down), MIN_PX);
        setDraft(resizeSplit(latest.current.root, splitter.path, sizes));
      },
      (isDone) => {
        setDraft(undefined);
        const now = latest.current;
        if (isDone && sizes !== splitter.sizes)
          now.onChange(resizeSplit(now.root, splitter.path, sizes));
      },
    );
  };

  const namesOf = (side: string[]) => side.map((id) => windows[id]!.name).join(', ');

  const ids = Object.keys(boxes.windows).sort();
  return (
    <div className={`${styles.tiling} ${dragged ? styles.dragging : ''}`}>
      <div ref={area} className={styles.area}>
        {!ids.length && <p className={`${styles.empty} dim`}>{empty}</p>}
        {/* Sorted by id, not by place: moving a window never moves its element. */}
        {ids.map((id) => (
          <TileFrame
            key={id}
            id={id}
            style={fluid ? fluid[id]! : px(boxes.windows[id]!)}
            name={windows[id]!.name}
            renderTitle={windows[id]!.renderTitle}
            onGrab={grab}
            onClose={onClose}
          >
            {windows[id]!.content}
          </TileFrame>
        ))}
        {boxes.splitters.map((splitter) => (
          <div
            key={`${splitter.path.join('.')}:${splitter.before}`}
            role="separator"
            // Windows side by side have an upright line between them.
            aria-orientation={splitter.dir === 'row' ? 'vertical' : 'horizontal'}
            aria-label={`Resize ${namesOf(splitter.sides[0])} and ${namesOf(splitter.sides[1])}`}
            className={`${styles.splitter} ${styles[splitter.dir]}`}
            style={px(splitter.box)}
            onPointerDown={(event) => resize(splitter, event)}
          />
        ))}
        {target && <div className={styles.preview} style={px(target.preview)} />}
      </div>
    </div>
  );
}
