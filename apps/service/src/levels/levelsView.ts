import type { Interval, LevelColumn, LevelRow, LevelsView, Market, SummaryRow } from '@tapelog/contracts';
import { DEFAULTS, alignShift, confirmThreshold, type Alignment } from '@tapelog/core';
import type { Segment, Storage } from '../storage/index.ts';
import type { BarCache } from './BarCache.ts';
import { levelRows } from './levelRows.ts';
import type { LevelQuery } from './types.ts';

type Reader = Pick<Storage, 'bars' | 'series' | 'segments'>;

const REFERENCE: Alignment = { offset: 0, shift: 0 };

const volumeOf = (row: LevelRow) => row.buyUsd + row.sellUsd;

/** Levels of a market, aligned to the reference market unless it is the reference itself. */
export function levelColumn(
	storage: Reader,
	cache: BarCache,
	market: Market,
	reference: number | undefined,
	query: LevelQuery,
): LevelColumn {
	const gaps = gapsOf(storage.segments.list(market.id), query.fromTs, query.toTs);
	return {
		market: market.id,
		...(reference === undefined ? REFERENCE : align(storage, reference, market.id, query)),
		rows: levelRows(storage, cache, market, query),
		gaps,
		isIncomplete: gaps.some(({ fromTs, toTs }) => toTs - fromTs > DEFAULTS.shortHoleMs),
	};
}

/** Parts of the period without stored data, up to the market's last stored trade: it may be quiet after that. */
function gapsOf(segments: Segment[], fromTs: number, toTs: number): Interval[] {
	const endTs = Math.min(toTs, segments.at(-1)?.toTs ?? toTs);
	const gaps: Interval[] = [];
	let reachedTs = fromTs;
	for (const segment of segments) {
		if (reachedTs >= endTs) break;
		if (segment.fromTs > reachedTs) gaps.push({ fromTs: reachedTs, toTs: Math.min(segment.fromTs, endTs) });
		reachedTs = Math.max(reachedTs, segment.toTs);
	}
	if (reachedTs < endTs) gaps.push({ fromTs: reachedTs, toTs: endTs });
	return gaps;
}

/** The columns and their sum aligned to the first column, the reference. */
export const levelsView = (columns: LevelColumn[], step: number): LevelsView => ({
	columns,
	summary: summarize(columns, step),
});

/** Alignment by the close differences over the period, checked against the reference's last common price. */
function align(storage: Reader, reference: number, market: number, { fromTs, toTs, step }: LevelQuery) {
	const diffs = storage.bars.closeDiffs(reference, market, fromTs, toTs);
	const price = diffs.at(-1)?.refClose ?? 0; // without common seconds there is no offset to check
	return alignShift(
		diffs.map((row) => row.diff),
		step,
		price,
		DEFAULTS.maxOffsetShare,
	);
}

/**
 * Volume of the aligned columns by reference level, from the highest. An incomplete column adds its volume, but
 * does not confirm: its levels lack volume, so its threshold and shares are not comparable. Short gaps lack too
 * little to matter.
 */
function summarize(columns: LevelColumn[], step: number): SummaryRow[] {
	const summary = new Map<number, SummaryRow>();
	for (const { market, shift, rows, isIncomplete } of columns) {
		if (shift === null) continue;
		const threshold = isIncomplete
			? Infinity
			: (confirmThreshold(rows.map(volumeOf), DEFAULTS.confirmPct) ?? Infinity);
		for (const row of rows) {
			const level = row.level - shift;
			const total = summary.get(level) ?? { level, price: level * step, buyUsd: 0, sellUsd: 0, confirmedBy: [] };
			summary.set(level, total);
			total.buyUsd += row.buyUsd;
			total.sellUsd += row.sellUsd;
			if (volumeOf(row) >= threshold) total.confirmedBy.push(market);
		}
	}
	return [...summary.values()].sort((a, b) => b.level - a.level);
}
