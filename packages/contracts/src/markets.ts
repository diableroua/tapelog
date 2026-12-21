export const MARKET_TYPES = ['spot', 'usdm', 'coinm'] as const;
/** Spot, futures settled in dollars, futures settled in the coin. */
export type MarketType = (typeof MARKET_TYPES)[number];

/** One type of market on one exchange. GET /api/venues */
export type Venue = { exchange: string; type: MarketType };

/** What has to be known about a ticker to read its trades. */
export type Instrument = {
	symbol: string;
	/** Size of one contract in the exchange's own unit, null when trade sizes are in coins. Only its connector reads it. */
	contractSize: number | null;
};

/** A ticker offered by an exchange. GET /api/tickers */
export type Ticker = Instrument & {
	/** The coin, the same on every exchange: BTC for BTCUSDT and BTCUSD_PERP. */
	base: string;
	tickSize: number;
	price: number;
	volumeUsd: number;
};

/** A recorded ticker. GET /api/markets */
export type Market = Instrument & {
	id: number;
	exchange: string;
	type: MarketType;
	base: string;
	tickSize: number;
	/** Base level step and the steps offered by the interface, all multiples of it. */
	baseStep: number;
	steps: number[];
};
