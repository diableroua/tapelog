import { toBps } from './toBps.ts';
import type { Series, Trade } from './types.ts';

type Open = Omit<Series, 'knownTs' | 'effectBps'>;

/** Builds series for one ticker on one exchange. */
export class SeriesBuilder {
	#open: Open[] = [];
	#price: number | undefined;
	#gapMs: number;

	/** `price` is the last price before the first trade, when these trades continue earlier ones. */
	constructor(gapMs: number, price?: number) {
		this.#gapMs = gapMs;
		this.#price = price;
	}

	/** Returns series that became known by this trade, in time order. An off-book trade changes nothing. */
	push(trade: Trade): Series[] {
		// Not aggression into the book: not even its time may close a series.
		if (trade.offBook) return [];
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
