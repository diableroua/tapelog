// What the service and the interface agree on.
export const MARKET_TYPES = ['spot', 'usdm', 'coinm'] as const;
/** Spot, futures settled in dollars, futures settled in the coin. */
export type MarketType = (typeof MARKET_TYPES)[number];

/** What has to be known about a ticker to read its trades. */
export type Instrument = {
	symbol: string;
	/** Dollars in one contract, null when trade sizes are in coins. */
	contractUsd: number | null;
};

/** A ticker offered by an exchange. GET /api/tickers */
export type Ticker = Instrument & { tickSize: number; price: number; volumeUsd: number };

/** A recorded ticker. GET /api/markets */
export type Market = Instrument & {
	id: number;
	exchange: string;
	type: MarketType;
	tickSize: number;
	/** Base level step and the steps offered by the interface, all multiples of it. */
	baseStep: number;
	steps: number[];
};

export type SeriesRow = {
	market: number;
	knownTs: number;
	side: 1 | -1;
	startTs: number;
	priceBefore: number;
	lastPrice: number;
	usd: number;
	trades: number;
	effectBps: number;
	/** null until the past 24 h are loaded. */
	sizeRank: number | null;
	efficiency: number | null;
	label: 'pushed' | 'absorbed' | null;
	ret10: number | null;
	ret60: number | null;
	ret300: number | null;
	revertedTs: number | null;
};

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

export type Mark = {
	id: number;
	market: number;
	ts: number;
	price: number;
	direction: 1 | -1;
	/** Move in the expected direction after 5, 15 and 60 min, bps before costs. */
	moves: (number | null)[];
};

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

/** GET /api/level */
export type LevelDetail = { visits: VisitRow[]; series: SeriesRow[] };

/** One message of /api/stream. */
export type LiveUpdate = { status: Status[]; series: SeriesRow[] };
