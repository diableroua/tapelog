import { MAX_LAG_MS } from '../params.ts';
import { toBps, type Tick } from '../series/index.ts';
import type { Visit } from './VisitDetector.ts';

export type Result = 'held' | 'broken' | 'none';

export type Reaction<T> = {
	visit: T;
	result: Result;
	entryTs: number;
	entryPrice: number;
	exitTs: number;
	exitPrice: number;
	/** Move against the approach, before costs. */
	fadeBps: number;
};

type Active<T> = { visit: T; ts: number; price: number };

/**
 * Prices strictly between which a reaction entered at `price` cannot reach X either way, whatever its approach.
 * The bounds are narrowed by a billionth of the price: rounding in toBps is many orders of magnitude smaller,
 * so a price inside them never gives |fadeBps| >= X. With X <= 0 the range is empty.
 */
const quietRange = (price: number, xBps: number) => ({
	below: price * (1 - xBps / 10_000) * (1 + 1e-9),
	above: price * (1 + xBps / 10_000) * (1 - 1e-9),
});

/** Which comes first from the entry price: X against the approach, X along it, or the horizon. */
export class ReactionTracker<T extends Visit> {
	#waiting: T[] = [];
	#active: Active<T>[] = [];
	#xBps: number;
	#horizonMs: number;
	#delayMs: number;
	#maxLagMs: number;
	#lastPrice: number | undefined;
	/** The narrowest quiet range of the active reactions: inside it only the horizon can end one. */
	#quiet = { below: -Infinity, above: Infinity };

	constructor(xBps: number, horizonMs: number, delayMs = 0, maxLagMs = MAX_LAG_MS) {
		this.#xBps = xBps;
		this.#horizonMs = horizonMs;
		this.#delayMs = delayMs;
		this.#maxLagMs = maxLagMs;
	}

	add(visit: T) {
		this.#waiting.push(visit);
	}

	/**
	 * A reaction is dropped when the first trade after its horizon comes more than maxLagMs late.
	 * A hole inside the horizon is not noticed here: the caller must start over after it.
	 */
	push(trade: Tick): Reaction<T>[] {
		const done: Reaction<T>[] = [];
		const expired = this.#active.length > 0 && this.#active[0]!.ts + this.#horizonMs <= trade.ts;
		const mayReachX = trade.price <= this.#quiet.below || trade.price >= this.#quiet.above;
		// Checking every active reaction at every price is what makes long periods slow.
		if (expired || (trade.price !== this.#lastPrice && mayReachX)) {
			this.#active = this.#active.filter(({ visit, ts, price }) => {
				const lateMs = trade.ts - ts - this.#horizonMs;
				if (lateMs > this.#maxLagMs) return false;
				const fadeBps = toBps(price, trade.price, visit.approach === 1 ? -1 : 1);
				const result =
					lateMs >= 0
						? 'none'
						: fadeBps >= this.#xBps
							? 'held'
							: fadeBps <= -this.#xBps
								? 'broken'
								: undefined;
				if (!result) return true;
				done.push({
					visit,
					result,
					entryTs: ts,
					entryPrice: price,
					exitTs: trade.ts,
					exitPrice: trade.price,
					fadeBps,
				});
				return false;
			});
			this.#quiet = { below: -Infinity, above: Infinity };
			for (const { price } of this.#active) this.#narrowQuiet(price);
		}
		this.#lastPrice = trade.price;
		while (this.#waiting.length && this.#waiting[0]!.ts + this.#delayMs <= trade.ts) {
			const visit = this.#waiting.shift()!;
			if (trade.ts - visit.ts - this.#delayMs > this.#maxLagMs) continue;
			this.#active.push({ visit, ts: trade.ts, price: trade.price });
			this.#narrowQuiet(trade.price);
		}
		return done;
	}

	#narrowQuiet(entryPrice: number) {
		const { below, above } = quietRange(entryPrice, this.#xBps);
		this.#quiet = { below: Math.max(this.#quiet.below, below), above: Math.min(this.#quiet.above, above) };
	}
}
