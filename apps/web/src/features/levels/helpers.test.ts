import { expect, it } from 'vitest';
import type { LevelColumn, LevelRow, SummaryRow } from '../../api';
import {
	alignedRows,
	columnNote,
	coverageOf,
	inRange,
	levelRange,
	offsetText,
	refreshMs,
	reuseRows,
	sameNumbers,
} from './helpers';
import type { GridRow } from './types';

it('keeps levels that reach into the range', () => {
	const rows = [105, 101, 100, 99, 98, 90].map((level) => ({ level }));
	const range = levelRange(1000, 10, 1);
	expect(range).toEqual({ low: 99, high: 101 });
	expect(inRange(rows, range).map((row) => row.level)).toEqual([101, 100, 99]);
	// The bounds stay while the price moves inside a level, so the grid is not drawn again
	expect(levelRange(1004.9, 10, 1)).toEqual(levelRange(1000.1, 10, 1));
	expect(levelRange(1000, 10, 0)).toBe(null);
	expect(levelRange(null, 10, 1)).toBe(null);
	expect(inRange(rows, null)).toBe(rows);
});

const cell = (level: number) => ({ level, price: level * 10 }) as LevelRow;
const column = (market: number, shift: number | null, levels: number[], gaps: LevelColumn['gaps'] = []) => ({
	market,
	shift,
	offset: shift === null ? null : shift * 10,
	rows: levels.map(cell),
	gaps,
	isIncomplete: gaps.some(({ fromTs, toTs }) => toTs - fromTs > 300_000),
});
const gap = [{ fromTs: 1000, toTs: 400_000 }];
const shortGap = [{ fromTs: 1000, toTs: 6000 }];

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

it('counts only aligned columns without long gaps as those that can confirm', () => {
	const columns = [
		column(5, 0, [100]),
		column(7, 1, [100], gap),
		column(9, null, [100]),
		column(11, 0, [100], shortGap),
	];
	const shown = [5, null, 7, 9, 11];
	const exchanges = ['Binance', 'Spot', 'Bybit', 'OKX', 'Hyperliquid'];
	expect(coverageOf(columns, shown, exchanges)).toEqual({
		confirming: [
			[5, 'Binance'],
			[11, 'Hyperliquid'],
		],
		incomplete: ['Bybit'],
	});
	// A column no longer shown is left out
	expect(coverageOf(columns, [5], exchanges)).toEqual({ confirming: [[5, 'Binance']], incomplete: [] });
});

it('keeps the rows and numbers that did not change between polls', () => {
	const rowOf = (level: number, buyUsd: number): GridRow => ({
		level,
		price: level * 10,
		summary: undefined,
		cells: [{ ...cell(level), buyUsd }],
	});
	const previous = [rowOf(101, 1), rowOf(100, 2)];
	const next = reuseRows(previous, [rowOf(102, 1), rowOf(101, 1), rowOf(100, 3)]);
	expect(next[0]).toEqual(rowOf(102, 1));
	expect(next[1]).toBe(previous[0]);
	expect(next[2]).not.toBe(previous[1]);
	expect(next[2]!.cells[0]!.buyUsd).toBe(3);

	const maxima = [5, 7];
	expect(sameNumbers(maxima, [5, 7])).toBe(maxima);
	expect(sameNumbers(maxima, [5, 8])).toEqual([5, 8]);
	expect(sameNumbers(maxima, [5])).toEqual([5]);
});

it('asks for long periods less often and not again for a period that has ended', () => {
	const now = 1_000_000_000;
	const hours = (count: number) => count * 3600_000;
	expect(refreshMs({ name: '1h' }, now)).toBe(3000);
	expect(refreshMs({ name: '4h' }, now)).toBe(3000);
	expect(refreshMs({ name: '24h' }, now)).toBe(10_000);
	expect(refreshMs({ name: '7d' }, now)).toBe(20_000);
	expect(refreshMs({ name: 'custom', from: now - hours(2), to: now + hours(1) }, now)).toBe(3000);
	expect(refreshMs({ name: 'custom', from: now - hours(30), to: now + 1 }, now)).toBe(10_000);
	expect(refreshMs({ name: 'custom', from: now - hours(30), to: now }, now)).toBe(null);
});

it('says in one line why the levels of a column are missing or partial', () => {
	expect(columnNote(undefined, false, undefined)).toBe('No levels for this column');
	expect(columnNote(undefined, true, true)).toBe(null);
	expect(columnNote(column(5, 0, [100]), true, false)).toBe('Exchange disconnected: recent trades are missing');
	expect(columnNote(column(5, 0, []), true, true)).toBe('No trades in this period');
	expect(columnNote(column(5, null, [100]), true, true)).toBe('Not aligned: own prices, not in the summary');
	expect(columnNote(column(5, 0, [100], gap), true, undefined)).toBe('Gaps in this period: volume is partial');
	expect(columnNote(column(5, 0, [100], shortGap), true, true)).toBe('Short gaps in this period, under 5 min each');
	expect(columnNote(column(5, 0, [100]), true, true)).toBe(null);
});
