/** Aggressor side: 1 buy, -1 sell. */
export type Side = 1 | -1;

export type Trade = {
	/** Unique within a market. Its form depends on the exchange. */
	id: number | string;
	ts: number;
	price: number;
	qty: number;
	side: Side;
	/** Agreed outside the order book: counted in level volume only. */
	offBook?: true;
};

/** A price at a moment: a trade or a point of a bar. */
export type Tick = Pick<Trade, 'ts' | 'price'>;

export type Series = {
	side: Side;
	startTs: number;
	lastTs: number;
	knownTs: number;
	priceBefore: number;
	lastPrice: number;
	usd: number;
	trades: number;
	effectBps: number;
};
