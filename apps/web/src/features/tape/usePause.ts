import { useState } from 'preact/hooks';
import type { SeriesRow } from '../../api';
import { rowKey } from './helpers';

/** Holds the set of rows still while paused. Values of the held rows keep updating. */
export function usePause(rows: SeriesRow[]) {
	const [held, setHeld] = useState<SeriesRow[] | null>(null);
	const actions = { pause: () => rows.length > 0 && setHeld(rows), resume: () => setHeld(null) };
	if (!held) return { rows, isPaused: false, waiting: 0, ...actions };
	const latest = new Map(rows.map((row) => [rowKey(row), row]));
	return {
		rows: held.map((row) => latest.get(rowKey(row)) ?? row),
		isPaused: true,
		waiting: rows.filter((row) => row.knownTs > held[0]!.knownTs).length,
		...actions,
	};
}
