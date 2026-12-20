import { levelHistory, toBps } from '@tapelog/core';
import type { LevelRow, Market, Mark, SeriesRow, VisitRow } from './api.ts';
import type { Storage } from './storage.ts';

const MAX_LAG_MS = 10_000;
const MARK_DELAY_MS = 1000;
const MARK_HORIZONS_MS = [5, 15, 60].map((min) => min * 60_000);

export type LevelQuery = { fromTs: number; toTs: number; step: number; xBps: number; horizonMs: number };

/** How many base levels make one level of this step. */
const stepFactor = (market: Market, step: number) => Math.round(step / market.baseStep);

/** Level of the series' last price. */
const levelOf = (price: number, step: number) => Math.floor(price / step + 1e-9);

export function levelRows(
	storage: Storage,
	market: Market,
	{ fromTs, toTs, step, xBps, horizonMs }: LevelQuery,
): LevelRow[] {
	const rows = new Map<number, LevelRow>();
	for (const v of storage.volumes(market.id, fromTs, toTs, stepFactor(market, step))) {
		rows.set(v.level, {
			level: v.level,
			price: v.level * step,
			buyUsd: v.buyUsd,
			sellUsd: v.sellUsd,
			trades: v.trades,
			recentShare: v.recentUsd / (v.buyUsd + v.sellUsd),
			visits: 0,
			held: 0,
			broken: 0,
			lastVisitTs: null,
			largest: null,
		});
	}
	const { visits, reactions } = levelHistory(storage.bars(market.id, fromTs, toTs), step, xBps, horizonMs);
	for (const visit of visits) {
		const row = rows.get(visit.level);
		if (!row) continue;
		row.visits++;
		row.lastVisitTs = visit.ts;
		const result = reactions.get(visit)?.result;
		if (result === 'held') row.held++;
		if (result === 'broken') row.broken++;
	}
	for (const { usd, side, label, level } of storage.largest(market.id, fromTs, toTs, step)) {
		const row = rows.get(level);
		if (row) row.largest = { usd, side, label };
	}
	return [...rows.values()];
}

export function levelDetail(
	storage: Storage,
	market: Market,
	level: number,
	query: LevelQuery,
): { visits: VisitRow[]; series: SeriesRow[] } {
	const { fromTs, toTs, step, xBps, horizonMs } = query;
	const { visits, reactions } = levelHistory(storage.bars(market.id, fromTs, toTs), step, xBps, horizonMs);
	return {
		visits: visits
			.filter((v) => v.level === level)
			.map((v) => ({ ts: v.ts, price: v.price, approach: v.approach, result: reactions.get(v)?.result ?? null }))
			.reverse(),
		series: storage
			.largestAt(market.id, fromTs, toTs, level * step, (level + 1) * step)
			.filter((s) => levelOf(s.lastPrice, step) === level),
	};
}

/** Result of following a mark: enter 1 s later, exit at the first price after the horizon. */
export function withMoves(storage: Storage, mark: Omit<Mark, 'moves'>): Mark {
	const at = (ts: number) => {
		const bar = storage.nextBar(mark.market, Math.ceil(ts / 1000) * 1000);
		return bar && bar.ts - ts <= MAX_LAG_MS ? bar : undefined;
	};
	const entry = at(mark.ts + MARK_DELAY_MS);
	const moves = MARK_HORIZONS_MS.map((horizon) => {
		const exit = entry && at(entry.ts + horizon);
		return entry && exit ? toBps(entry.open, exit.open, mark.direction) : null;
	});
	return { ...mark, moves };
}
