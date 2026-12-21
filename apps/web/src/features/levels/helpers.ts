import type { LevelColumn, LevelsView } from '../../api';
import { bounds, exactPrice, signedPrice } from '../../lib';
import type { GridRow, LevelQuery } from './types';

/** Request parameters of a query at this moment. */
export const toParams = ({ period, step, xBps, horizonMin }: LevelQuery, now: number) => ({
	...bounds(period, now),
	step,
	x: xBps,
	horizon: horizonMin * 60_000,
});

/**
 * Levels to subtract from a column's own levels to reach the reference scale.
 * A column that is not aligned is shown at its own prices: it stays out of the summary.
 */
export const shiftOf = (column: Pick<LevelColumn, 'shift'> | undefined) => column?.shift ?? 0;

/** Levels that reach into ±rangePct around the price. 0 keeps all. */
export function inRange<T extends { price: number }>(
	rows: T[],
	step: number,
	price: number | null,
	rangePct: number,
): T[] {
	if (!rangePct || price === null) return rows;
	const reach = (price * rangePct) / 100;
	return rows.filter((row) => row.price + step > price - reach && row.price <= price + reach);
}

/**
 * The union of the levels of the summary and of every column on the reference scale, from the highest.
 * `shown` gives the market of each column of the screen, null for a column without levels.
 */
export function alignedRows({ columns, summary }: LevelsView, shown: (number | null)[], step: number): GridRow[] {
	const rows = new Map<number, GridRow>();
	const rowAt = (level: number) => {
		const row = rows.get(level) ?? {
			level,
			price: level * step,
			summary: undefined,
			cells: shown.map(() => undefined),
		};
		rows.set(level, row);
		return row;
	};
	for (const total of summary) rowAt(total.level).summary = total;
	for (const column of columns) {
		const index = shown.indexOf(column.market);
		if (index < 0) continue;
		for (const cell of column.rows) rowAt(cell.level - shiftOf(column)).cells[index] = cell;
	}
	return [...rows.values()].sort((a, b) => b.level - a.level);
}

/** Offset of a column from the reference, as shown in its header. */
export function offsetText(column: LevelColumn | undefined, isReference: boolean, tickSize: number): string {
	if (isReference) return 'reference';
	if (!column) return '';
	if (column.shift === null) return 'not aligned';
	return signedPrice(column.offset ?? 0, tickSize);
}

/** Price bounds of a level, as a title. */
export const levelTitle = (level: number, step: number) =>
	`${exactPrice(level * step, step)}–${exactPrice((level + 1) * step, step)}`;
