import { useState } from 'preact/hooks';
import type { GridRow } from './types';

/** A cell of the grid: the reference level of its line and its column, SUMMARY_COLUMN for the summary. */
export type GridCell = { level: number; column: number };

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
 */
export function useGridFocus(rows: GridRow[], columnCount: number, home: number | null) {
	const [focused, setFocused] = useState<GridCell | null>(null);
	const has = (level: number | null | undefined) => rows.some((row) => row.level === level);
	const level = has(focused?.level) ? focused!.level : has(home) ? home : (rows[0]?.level ?? null);
	const active: GridCell | null = level === null ? null : { level, column: focused?.column ?? SUMMARY_COLUMN };

	const move = (event: KeyboardEvent) => {
		const delta = MOVES[event.key];
		if (!delta || !active || !cellOf(event.target)) return;
		event.preventDefault();
		const index = rows.findIndex((row) => row.level === active.level);
		const next = {
			level: rows[clamp(index + delta.rows, 0, rows.length - 1)]!.level,
			column: clamp(active.column + delta.columns, SUMMARY_COLUMN, columnCount - 1),
		};
		const grid = event.currentTarget as HTMLElement;
		// Focusing the cell reports it back through `focusIn`.
		grid.querySelector<HTMLElement>(`[data-level="${next.level}"] > [data-column="${next.column}"]`)?.focus();
	};
	return { active, move, focusIn: (cell: GridCell) => setFocused(cell) };
}
