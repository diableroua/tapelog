import type { LevelColumn, LevelRow, LevelsView, Market, SummaryRow } from '@tapelog/contracts';
import { DEFAULTS, alignShift, confirmThreshold, type Alignment } from '@tapelog/core';
import type { Storage } from '../storage/index.ts';
import { levelRows } from './levelRows.ts';
import type { LevelQuery } from './types.ts';

type Reader = Pick<Storage, 'bars' | 'series' | 'segments'>;

const REFERENCE: Alignment = { offset: 0, shift: 0 };

const volumeOf = (row: LevelRow) => row.buyUsd + row.sellUsd;

/** Levels of each market and their sum aligned to the first market, the reference. */
export function levelsView(storage: Reader, markets: Market[], query: LevelQuery): LevelsView {
	const [reference] = markets;
	const columns = markets.map((market): LevelColumn => ({
		market: market.id,
		...(market === reference ? REFERENCE : align(storage, reference!.id, market.id, query)),
		rows: levelRows(storage, market, query),
	}));
	return { columns, summary: summarize(columns, query.step) };
}

/** Alignment by the close differences over the period, checked against the reference's last common price. */
function align(storage: Reader, reference: number, market: number, { fromTs, toTs, step }: LevelQuery) {
	const diffs = storage.bars.closeDiffs(reference, market, fromTs, toTs);
	const price = diffs.at(-1)?.refClose ?? 0; // without common seconds there is no offset to check
	return alignShift(
		diffs.map((row) => row.diff),
		step,
		price,
	);
}

/** Volume of the aligned columns by reference level, from the highest. */
function summarize(columns: LevelColumn[], step: number): SummaryRow[] {
	const summary = new Map<number, SummaryRow>();
	for (const { market, shift, rows } of columns) {
		if (shift === null) continue;
		const threshold = confirmThreshold(rows.map(volumeOf), DEFAULTS.confirmPct) ?? Infinity;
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
