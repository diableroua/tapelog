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
