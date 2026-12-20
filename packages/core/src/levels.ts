import { toBps, type Side, type Tick } from './series.ts';
import { HOUR } from './time.ts';

/** A price is not known when the first trade after a moment comes later than this. */
export const MAX_LAG_MS = 10_000;

/** Index of the price bucket. The small shift keeps prices on an edge from falling below it. */
export const levelOf = (price: number, step: number) => Math.floor(price / step + 1e-9);

export type Visit = { level: number; ts: number; price: number; approach: Side };

/** Finds visits: price enters a bucket after being at least one step away from it. */
export class VisitDetector {
	#step: number;
	#level: number | undefined;
	/** Levels price has not yet moved one step away from. */
	#near = new Set<number>();

	constructor(step: number) {
		this.#step = step;
	}

	push(trade: Tick): Visit | undefined {
		const level = levelOf(trade.price, this.#step);
		const previous = this.#level;
		if (level === previous) return;
		this.#level = level;
		for (const near of this.#near) if (Math.abs(near - level) >= 2) this.#near.delete(near);
		if (this.#near.has(level)) return;
		this.#near.add(level);
		// The approach direction of the very first level is unknown.
		if (previous === undefined) return;
		return { level, ts: trade.ts, price: trade.price, approach: level > previous ? 1 : -1 };
	}
}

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

/** Counts events per level and key within a lookback. Events must arrive in time order. */
export class LevelCounter {
	#times = new Map<string, number[]>();
	#maxMs: number;

	constructor(maxMs: number) {
		this.#maxMs = maxMs;
	}

	add(level: number, key: string, ts: number) {
		const id = `${level}:${key}`;
		const times = this.#times.get(id) ?? [];
		if (times.length && times[0]! <= ts - this.#maxMs) {
			times.splice(0, times.findLastIndex((t) => t <= ts - this.#maxMs) + 1);
		}
		times.push(ts);
		this.#times.set(id, times);
	}

	count(level: number, key: string, now: number, lookbackMs: number): number {
		const times = this.#times.get(`${level}:${key}`) ?? [];
		return times.length - 1 - times.findLastIndex((t) => t <= now - lookbackMs);
	}
}

/** Volume per level in hourly chunks: the lookback is rounded to whole hours. */
export class LevelVolume {
	#hours = new Map<number, Map<number, number>>();
	#maxHours: number;

	constructor(maxMs: number) {
		this.#maxHours = maxMs / HOUR;
	}

	add(level: number, ts: number, usd: number) {
		const hour = Math.floor(ts / HOUR);
		let levels = this.#hours.get(hour);
		if (!levels) {
			levels = new Map();
			this.#hours.set(hour, levels);
			for (const old of this.#hours.keys()) if (old <= hour - this.#maxHours) this.#hours.delete(old);
		}
		levels.set(level, (levels.get(level) ?? 0) + usd);
	}

	/** Share of levels traded in the lookback with less volume than this one, 0–100. */
	rank(level: number, now: number, lookbackMs: number): number {
		const totals = new Map<number, number>();
		const hour = Math.floor(now / HOUR);
		for (let h = hour - lookbackMs / HOUR + 1; h <= hour; h++) {
			for (const [l, usd] of this.#hours.get(h) ?? []) totals.set(l, (totals.get(l) ?? 0) + usd);
		}
		const own = totals.get(level);
		if (own === undefined) return 0;
		let below = 0;
		for (const usd of totals.values()) if (usd < own) below++;
		return (100 * below) / totals.size;
	}
}
