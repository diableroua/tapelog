/** Aggressor side: 1 buy, -1 sell. */
export type Side = 1 | -1;

export type Trade = {
	/** Unique within a market. Its form depends on the exchange. */
	id: number | string;
	ts: number;
	price: number;
	qty: number;
	side: Side;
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

type Open = Omit<Series, 'knownTs' | 'effectBps'>;

export const toBps = (from: number, to: number, side: Side) => (to / from - 1) * 10_000 * side;

/** Builds series for one ticker on one exchange. */
export class SeriesBuilder {
	#open: Open[] = [];
	#price: number | undefined;
	#gapMs: number;

	constructor(gapMs: number) {
		this.#gapMs = gapMs;
	}

	/** Returns series that became known by this trade, in time order. */
	push(trade: Trade): Series[] {
		const closed = this.advance(trade.ts);
		const open = this.#open.find((s) => s.side === trade.side);
		const usd = trade.price * trade.qty;
		if (open) {
			open.lastTs = trade.ts;
			open.lastPrice = trade.price;
			open.usd += usd;
			open.trades++;
		} else if (this.#price !== undefined) {
			this.#open.push({
				side: trade.side,
				startTs: trade.ts,
				lastTs: trade.ts,
				priceBefore: this.#price,
				lastPrice: trade.price,
				usd,
				trades: 1,
			});
		}
		this.#price = trade.price;
		return closed;
	}

	/** Closes series whose pause exceeded the limit by ts. */
	advance(ts: number): Series[] {
		const isDone = (s: Open) => ts - s.lastTs > this.#gapMs;
		if (!this.#open.some(isDone)) return [];
		const closed = this.#open
			.filter(isDone)
			.map((s) => ({
				...s,
				knownTs: s.lastTs + this.#gapMs,
				effectBps: toBps(s.priceBefore, s.lastPrice, s.side),
			}))
			.sort((a, b) => a.knownTs - b.knownTs || b.side - a.side);
		this.#open = this.#open.filter((s) => !isDone(s));
		return closed;
	}
}
