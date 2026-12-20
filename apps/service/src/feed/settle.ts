import type { SeriesRow } from '@tapelog/contracts';
import { aftermath, type Bar } from '@tapelog/core';
import type { Storage } from '../storage/index.ts';

/** After this time nothing about a series can change. */
const SETTLE_MS = 301_000;
/** How far back unsettled series are looked for. Longer than SETTLE_MS, so that each is seen once it is final. */
export const SETTLE_LOOKBACK_MS = 310_000;
/** Bars before the series that its first value may need. */
const LEAD_MS = 11_000;

type Stores = Pick<Storage, 'series' | 'bars'>;

/** Fills in what happened after series, as known by `now`. Returns the changed rows. */
export function settle(storage: Stores, market: number, fromTs: number, now: number): SeriesRow[] {
	const rows = storage.series.unsettled(market, fromTs, now);
	if (!rows.length) return [];
	const bars = storage.bars.range(market, rows[0]!.knownTs - LEAD_MS, now);
	const changed = [];
	let start = 0;
	for (const row of rows) {
		while (start < bars.length && bars[start]!.ts < row.knownTs - LEAD_MS) start++;
		let end = start;
		while (end < bars.length && bars[end]!.ts <= row.knownTs + SETTLE_MS) end++;
		const next = withAftermath(row, bars.slice(start, end), now);
		const settled = now >= row.knownTs + SETTLE_MS;
		if (settled || isChanged(row, next)) changed.push({ ...next, settled });
	}
	storage.series.saveAftermath(changed);
	return changed.map(({ settled: _, ...row }) => row);
}

function withAftermath(row: SeriesRow, bars: Bar[], now: number): SeriesRow {
	const { retention, revertedTs } = aftermath(row, bars, now);
	const [ret10, ret60, ret300] = retention as [number | null, number | null, number | null];
	return { ...row, ret10, ret60, ret300, revertedTs: row.label === 'pushed' ? revertedTs : null };
}

const isChanged = (row: SeriesRow, next: SeriesRow) =>
	(['ret10', 'ret60', 'ret300', 'revertedTs'] as const).some((field) => next[field] !== row[field]);
