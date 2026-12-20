import type { SeriesRow } from '../../api';

export const rowKey = ({ knownTs, side }: Pick<SeriesRow, 'knownTs' | 'side'>) => `${knownTs}:${side}`;

/**
 * Applies updates to rows sorted from the newest. Unchanged rows keep their identity.
 * New rows are added only on top: an update older than the newest row belongs to a row that is not shown.
 */
export function mergeRows(rows: SeriesRow[], updates: SeriesRow[], canAdd: boolean, limit: number): SeriesRow[] {
	if (!updates.length) return rows;
	const pending = new Map(updates.map((row) => [rowKey(row), row]));
	const merged = rows.map((row) => {
		const key = rowKey(row);
		const update = pending.get(key);
		pending.delete(key);
		return update ?? row;
	});
	if (!canAdd) return merged;
	const newest = rows[0]?.knownTs ?? 0;
	const added = [...pending.values()].filter((row) => row.knownTs >= newest).sort((a, b) => b.knownTs - a.knownTs);
	return [...added, ...merged].slice(0, limit);
}
