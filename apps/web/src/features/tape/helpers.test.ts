import { expect, it } from 'vitest';
import type { SeriesRow } from '../../api';
import { mergeRows } from './helpers';

const row = (knownTs: number, usd = 1) => ({ knownTs, side: 1, usd }) as SeriesRow;
const brief = (rows: SeriesRow[]) => rows.map(({ knownTs, usd }) => [knownTs, usd]);

it('updates rows in place, adds new ones on top and keeps the limit', () => {
	const rows = [row(30), row(20), row(10)];
	const merged = mergeRows(rows, [row(20, 2), row(40), row(50), row(5)], true, 4);
	expect(brief(merged)).toEqual([
		[50, 1],
		[40, 1],
		[30, 1],
		[20, 2],
	]);
	expect(merged[2]).toBe(rows[0]);
});

it('does not add to a fixed period', () => {
	expect(brief(mergeRows([row(10)], [row(10, 3), row(20)], false, 9))).toEqual([[10, 3]]);
});
