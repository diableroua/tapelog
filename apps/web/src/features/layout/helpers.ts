import type { QueryObserverResult } from '@tanstack/react-query';
import type { Layout } from '../../api';
import {
  insertWindow,
  keepWindows,
  leavesOf,
  normalize,
  type Edge,
  type TileNode,
} from '../../components';
import { SIDE, TAPE, WINDOWS } from './constants';

export const tapeWindow = (exchange: string) => `${TAPE}${exchange}`;
export const isTape = (id: string) => id.startsWith(TAPE);
const isKnown = (id: string) => isTape(id) || Object.hasOwn(WINDOWS, id);

export const windowName = (id: string) =>
  isTape(id) ? `Tape: ${id.slice(TAPE.length)}` : (WINDOWS[id] ?? id);

/** Every window of a screen with a column for each of these exchanges, in the order of the Windows menu. */
export const windowsOf = (exchanges: string[]) => [
  'filters',
  'levels',
  ...exchanges.map(tapeWindow),
  'status',
  'detail',
  'marks',
];

/** Filters on top; levels over a row of tapes; status, level detail and marks on the right. */
export function defaultLayout(tapes: string[]): TileNode | null {
  return normalize({
    dir: 'column',
    children: [
      'filters',
      {
        dir: 'row',
        children: [
          {
            dir: 'column',
            children: ['levels', { dir: 'row', children: tapes, sizes: [] }],
            sizes: [6, 4],
          },
          { dir: 'column', children: SIDE, sizes: [2, 4, 4] },
        ],
        sizes: [78, 22],
      },
    ],
    sizes: [7, 93],
  });
}

/** A saved layout made valid, without windows this interface does not know; null when there is none. */
export function repairLayout(saved: Layout | null): Pick<Layout, 'root' | 'closed'> | null {
  if (!saved) return null;
  const root = keepWindows(normalize(saved.root), isKnown);
  const open = new Set(leavesOf(root));
  const closed = [...new Set(saved.closed)].filter((id) => isKnown(id) && !open.has(id));
  return { root, closed };
}

/** Where a window without a place goes: beside its neighbours in the default layout, else at an edge of all. */
function placeOf(
  id: string,
  root: TileNode | null,
  present: string[],
): [string | string[] | null, Edge, number] {
  const shown = leavesOf(root).filter((other) => present.includes(other));
  const neighbours = (group: string[]) => {
    const index = group.indexOf(id);
    const before = group.slice(0, index).findLast((other) => shown.includes(other));
    const after = group.slice(index + 1).find((other) => shown.includes(other));
    return { before, after };
  };
  if (isTape(id)) {
    const { before, after } = neighbours(present.filter(isTape));
    if (before) return [before, 'right', 0.5];
    if (after) return [after, 'left', 0.5];
    return shown.includes('levels') ? ['levels', 'bottom', 0.4] : [null, 'bottom', 0.4];
  }
  if (SIDE.includes(id)) {
    const { before, after } = neighbours(SIDE);
    if (before) return [before, 'bottom', 0.5];
    if (after) return [after, 'top', 0.5];
    return [null, 'right', 0.22];
  }
  if (id === 'filters') return [null, 'top', 0.07];
  // Every tape, hidden ones too: a hidden tape shown again stays under the levels.
  const tapes = leavesOf(root).filter(isTape);
  return tapes.length ? [tapes, 'top', 0.6] : [null, 'left', 0.7];
}

/**
 * The layout with a default place for every window of `present` (the windows the screen has now, in its order)
 * that is neither placed nor closed. Windows not present keep their place: a hidden column's tape comes back there.
 */
export function arrange(
  root: TileNode | null,
  closed: string[],
  present: string[],
): TileNode | null {
  let arranged = root;
  for (const id of present) {
    if (closed.includes(id) || leavesOf(arranged).includes(id)) continue;
    const [target, edge, share] = placeOf(id, arranged, present);
    arranged = insertWindow(arranged, id, target, edge, share);
  }
  return arranged;
}

/** Where the windows of the screen are: as saved, else as at first. */
export const placeWindows = (saved: Pick<Layout, 'root' | 'closed'> | null, present: string[]) =>
  arrange(saved ? saved.root : defaultLayout(present.filter(isTape)), saved?.closed ?? [], present);

/**
 * What the answer to `openLayoutQuery` means. The page may arrive with the layout already in it. It is shown at once,
 * but nothing can change it until the service has answered this page: on a reload the server draws the new page before
 * the old one has sent its last change, so the layout in the page can be the one before it, and a change would write
 * that over the saved one.
 */
export const layoutStateOf = ({
  data,
  isFetchedAfterMount,
  failureReason,
}: Pick<QueryObserverResult<Layout | null>, 'data' | 'isFetchedAfterMount' | 'failureReason'>) => ({
  layout: data ?? null,
  isReady: isFetchedAfterMount,
  /** The service could not be asked; it is asked again. */
  isFailed: !isFetchedAfterMount && failureReason !== null,
});

/**
 * Sends the last of quick changes `delayMs` after it, or at once on `flush`. A change made before the service has
 * answered is refused, so the saved value is never written over. `change` returns whether it took the change.
 */
export function createSaver<T>(send: (value: T, keepalive: boolean) => void, delayMs: number) {
  let pending: T | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = (keepalive: boolean) => {
    clearTimeout(timer);
    if (pending === null) return;
    const value = pending;
    pending = null;
    send(value, keepalive);
  };
  const change = (value: T, hasAnswered: boolean) => {
    if (!hasAnswered) return false;
    pending = value;
    clearTimeout(timer);
    timer = setTimeout(() => flush(false), delayMs);
    return true;
  };
  return { change, flush };
}
