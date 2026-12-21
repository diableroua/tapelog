import { expect, it } from 'vitest';
import type { LevelColumn, LevelRow, SummaryRow } from '../../api';
import { alignedRows, inRange, offsetText } from './helpers';

it('keeps levels that reach into the range', () => {
	const rows = [1050, 1010, 1000, 990, 980, 900].map((price) => ({ price }));
	expect(inRange(rows, 10, 1000, 1).map((row) => row.price)).toEqual([1010, 1000, 990]);
	expect(inRange(rows, 10, 1000, 0)).toBe(rows);
	expect(inRange(rows, 10, null, 1)).toBe(rows);
});

const cell = (level: number) => ({ level, price: level * 10 }) as LevelRow;
const column = (market: number, shift: number | null, levels: number[]): LevelColumn => ({
	market,
	shift,
	offset: shift === null ? null : shift * 10,
	rows: levels.map(cell),
	gaps: [],
});

it('puts every column on the reference scale and joins their levels', () => {
	const summary = [101, 100].map((level) => ({ level, price: level * 10 }) as SummaryRow);
	const columns = [column(5, 0, [101, 100]), column(7, 2, [103, 101]), column(9, null, [99])];
	const rows = alignedRows({ columns, summary }, [5, null, 7, 9], 10);
	expect(
		rows.map(({ level, price, summary, cells }) => [level, price, summary?.level, cells.map((c) => c?.level)]),
	).toEqual([
		[101, 1010, 101, [101, undefined, 103, undefined]],
		[100, 1000, 100, [100, undefined, undefined, undefined]],
		[99, 990, undefined, [undefined, undefined, 101, 99]],
	]);
});

it('leaves out columns that are no longer shown', () => {
	const rows = alignedRows({ columns: [column(5, 0, [100]), column(7, 0, [90])], summary: [] }, [5], 10);
	expect(rows.map((row) => [row.level, row.cells.length])).toEqual([[100, 1]]);
});

it('shows the offset of a column or why it has none', () => {
	expect(offsetText(column(5, 0, []), true, 0.1)).toBe('reference');
	expect(offsetText({ ...column(7, 1, []), offset: 12.34 }, false, 0.1)).toBe('+12.3');
	expect(offsetText({ ...column(7, -1, []), offset: -8 }, false, 0.1)).toBe('−8.0');
	expect(offsetText(column(9, null, []), false, 0.1)).toBe('not aligned');
	expect(offsetText(undefined, false, 0.1)).toBe('');
});
