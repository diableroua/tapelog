import type { SeriesRow } from './series.ts';

export type LevelRow = {
	level: number;
	price: number;
	buyUsd: number;
	sellUsd: number;
	trades: number;
	/** Share of the level volume traded in the second half of the period, 0–1. */
	recentShare: number;
	visits: number;
	held: number;
	broken: number;
	lastVisitTs: number | null;
	largest: { usd: number; side: 1 | -1; label: SeriesRow['label'] } | null;
};

export type VisitRow = {
	ts: number;
	price: number;
	approach: 1 | -1;
	/** null until it is decided, unknown when the needed trades are missing. */
	result: 'held' | 'broken' | 'none' | 'unknown' | null;
};

/** GET /api/level */
export type LevelDetail = { visits: VisitRow[]; series: SeriesRow[] };
