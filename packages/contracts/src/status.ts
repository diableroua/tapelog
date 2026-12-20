import type { SeriesRow } from './series.ts';

export type Interval = { fromTs: number; toTs: number };

export type Status = {
	market: number;
	connected: boolean;
	lastTs: number | null;
	price: number | null;
	/** Time reached by the history loader, null when nothing is loading. */
	loadingTs: number | null;
	error: string | null;
	loaded: Interval[];
};

/** One message of /api/stream. */
export type LiveUpdate = { status: Status[]; series: SeriesRow[] };
