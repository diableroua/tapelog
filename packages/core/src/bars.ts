import { DEFAULTS } from './labels.ts';
import { MAX_LAG_MS, ReactionTracker, VisitDetector, levelOf, type Reaction, type Visit } from './levels.ts';
import { toBps, type Series, type Tick, type Trade } from './series.ts';
import { MINUTE, SECOND } from './time.ts';

/** One second of prices, ts is its start. Seconds without trades have no bar. */
export type Bar = { ts: number; open: number; high: number; low: number; close: number };
/** Volume of one minute at one base level, split by aggressor. */
export type Cell = { minute: number; level: number; buyUsd: number; sellUsd: number; trades: number };

/** Collects bars and cells. Parts of one second or minute taken by separate drains must be merged by the caller. */
export class Aggregator {
	#baseStep: number;
	#bars = new Map<number, Bar>();
	#cells = new Map<string, Cell>();

	constructor(baseStep: number) {
		this.#baseStep = baseStep;
	}

	push({ ts, price, qty, side }: Trade) {
		const second = ts - (ts % SECOND);
		const bar = this.#bars.get(second);
		if (bar) {
			bar.high = Math.max(bar.high, price);
			bar.low = Math.min(bar.low, price);
			bar.close = price;
		} else this.#bars.set(second, { ts: second, open: price, high: price, low: price, close: price });

		const minute = ts - (ts % MINUTE);
		const level = levelOf(price, this.#baseStep);
		const key = `${minute}:${level}`;
		let cell = this.#cells.get(key);
		if (!cell) this.#cells.set(key, (cell = { minute, level, buyUsd: 0, sellUsd: 0, trades: 0 }));
		if (side === 1) cell.buyUsd += price * qty;
		else cell.sellUsd += price * qty;
		cell.trades++;
	}

	drain(): { bars: Bar[]; cells: Cell[] } {
		const result = { bars: [...this.#bars.values()], cells: [...this.#cells.values()] };
		this.#bars.clear();
		this.#cells.clear();
		return result;
	}
}

export const RETENTION_SEC = [10, 60, 300] as const;

export type Aftermath = {
	/** Move from the price before the series after 10 s, 1 min and 5 min, null if not known. */
	retention: (number | null)[];
	/** When at least half of the effect was lost, checked within 1 min. */
	revertedTs: number | null;
};

/** What happened after a series, from bars known by `now`. Precision is one second. */
export function aftermath(
	series: Pick<Series, 'side' | 'knownTs' | 'priceBefore' | 'lastPrice'>,
	bars: Bar[],
	now: number,
): Aftermath {
	const { side, knownTs, priceBefore, lastPrice } = series;
	const retention = RETENTION_SEC.map((sec) => {
		const at = knownTs + sec * SECOND;
		if (at > now) return null;
		const bar = bars.findLast((b) => b.ts + SECOND <= at);
		return bar && at - bar.ts <= MAX_LAG_MS ? toBps(priceBefore, bar.close, side) : null;
	});
	const limit = lastPrice - (lastPrice - priceBefore) * DEFAULTS.revertShare;
	const reverted = bars.find(
		(b) =>
			b.ts >= knownTs &&
			b.ts + SECOND <= Math.min(knownTs + DEFAULTS.revertMs, now) &&
			(side === 1 ? b.low <= limit : b.high >= limit),
	);
	return { retention, revertedTs: (lastPrice - priceBefore) * side > 0 && reverted ? reverted.ts + SECOND : null };
}

/** The order of high and low inside a second is unknown: a rising bar is read as open, low, high, close. */
function* ticks(bars: Iterable<Bar>): Generator<Tick> {
	for (const { ts, open, high, low, close } of bars) {
		yield { ts, price: open };
		yield { ts, price: close >= open ? low : high };
		yield { ts, price: close >= open ? high : low };
		yield { ts, price: close };
	}
}

/**
 * All visits and the finished reactions among them. Each part is a stretch of time without missing data:
 * what price did between the parts is unknown, so nothing is carried over.
 */
export function levelHistory(parts: Iterable<Bar>[], step: number, xBps: number, horizonMs: number) {
	const visits: Visit[] = [];
	const reactions = new Map<Visit, Reaction<Visit>>();
	for (const bars of parts) {
		const detector = new VisitDetector(step);
		const tracker = new ReactionTracker<Visit>(xBps, horizonMs);
		for (const tick of ticks(bars)) {
			const visit = detector.push(tick);
			if (visit) {
				visits.push(visit);
				tracker.add(visit);
			}
			for (const reaction of tracker.push(tick)) reactions.set(reaction.visit, reaction);
		}
	}
	return { visits, reactions };
}
