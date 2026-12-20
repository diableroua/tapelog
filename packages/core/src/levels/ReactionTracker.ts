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

/** Which comes first from the entry price: X against the approach, X along it, or the horizon. */
export class ReactionTracker<T extends Visit> {
	#waiting: T[] = [];
	#active: Active<T>[] = [];
	#xBps: number;
	#horizonMs: number;
	#delayMs: number;
	#maxLagMs: number;
	#lastPrice: number | undefined;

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
		if (expired || trade.price !== this.#lastPrice) {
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
		}
		this.#lastPrice = trade.price;
		while (this.#waiting.length && this.#waiting[0]!.ts + this.#delayMs <= trade.ts) {
			const visit = this.#waiting.shift()!;
			if (trade.ts - visit.ts - this.#delayMs > this.#maxLagMs) continue;
			this.#active.push({ visit, ts: trade.ts, price: trade.price });
		}
		return done;
	}
}
