import {
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import type { GridRow } from './types';

/** A cell of the grid: the reference level of its line and its column, SUMMARY_COLUMN for the summary. */
export interface GridCell {
  level: number;
  column: number;
}

export const SUMMARY_COLUMN = -1;

const MOVES: Record<string, { rows: number; columns: number }> = {
  ArrowUp: { rows: -1, columns: 0 },
  ArrowDown: { rows: 1, columns: 0 },
  ArrowLeft: { rows: 0, columns: -1 },
  ArrowRight: { rows: 0, columns: 1 },
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** The cell an element belongs to, null outside the cells. */
export function cellOf(target: EventTarget | null): GridCell | null {
  const cell = (target as Element | null)?.closest<HTMLElement>('[data-column]');
  const level = cell?.parentElement?.dataset.level;
  if (!cell || level === undefined) return null;
  return { level: Number(level), column: Number(cell.dataset.column) };
}

/**
 * One tab stop for the whole grid (roving tabindex): the last focused cell, else the cell of `home` in the summary,
 * else the first line. Arrow keys move the focus between cells.
 * `byKeys` is the level of the focused cell when the keys brought the focus there. It is recorded as the focus moves:
 * the browser turns `:focus-visible` on for a clicked cell too at the next key press.
 */
export function useGridFocus(
  grid: RefObject<HTMLElement | null>,
  rows: GridRow[],
  columnCount: number,
  home: number | null,
) {
  const [focused, setFocused] = useState<GridCell | null>(null);
  const [isByKeys, setIsByKeys] = useState(false);
  /** The cell focused when the window lost the focus: it gets it back as it was. */
  const left = useRef<EventTarget | null>(null);
  // A focused cell that leaves the grid takes the focus along without an event.
  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- only the page knows, after the lines have changed
    if (isByKeys && !grid.current?.contains(document.activeElement)) setIsByKeys(false);
  }, [grid, isByKeys, rows, columnCount]);
  const has = (level: number | null | undefined) => rows.some((row) => row.level === level);
  let level = rows[0]?.level ?? null;
  if (has(focused?.level)) level = focused!.level;
  else if (has(home)) level = home;
  const active: GridCell | null =
    level === null ? null : { level, column: focused?.column ?? SUMMARY_COLUMN };

  const move = (event: KeyboardEvent) => {
    const delta = MOVES[event.key];
    if (!delta || !active || !cellOf(event.target)) return;
    event.preventDefault();
    setIsByKeys(true); // also at the edge, where the focus stays
    const index = rows.findIndex((row) => row.level === active.level);
    const next = {
      level: rows[clamp(index + delta.rows, 0, rows.length - 1)]!.level,
      column: clamp(active.column + delta.columns, SUMMARY_COLUMN, columnCount - 1),
    };
    // Focusing the cell reports it back through `focusIn`.
    grid.current
      ?.querySelector<HTMLElement>(`[data-level="${next.level}"] > [data-column="${next.column}"]`)
      ?.focus();
  };
  const focusIn = (event: FocusEvent) => {
    const cell = cellOf(event.target);
    if (cell) setFocused(cell);
    if (event.target !== left.current)
      setIsByKeys(cell !== null && event.target.matches(':focus-visible'));
    left.current = null;
  };
  const focusOut = (event: FocusEvent) => {
    if (document.activeElement === event.target) left.current = event.target;
    else setIsByKeys(false);
  };
  return {
    active,
    byKeys: isByKeys && focused ? focused.level : null,
    move,
    focusIn,
    focusOut,
    pointerDown: () => setIsByKeys(false),
  };
}
