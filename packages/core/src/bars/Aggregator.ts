import { levelOf } from '../levels/levelOf.ts';
import type { Trade } from '../series/index.ts';
import { MINUTE, SECOND } from '../time.ts';
import type { Bar, Cell } from './types.ts';

/** Collects bars and cells. Parts of one second or minute taken by separate drains must be merged by the caller. */
export class Aggregator {
	#baseStep: number;
	#bars = new Map<number, Bar>();
	#cells = new Map<string, Cell>();

	constructor(baseStep: number) {
		this.#baseStep = baseStep;
	}

	/** An off-book trade adds volume to its cell but no price to the bars. */
	push({ ts, price, qty, side, offBook }: Trade) {
		if (!offBook) this.#addPrice(ts, price);
		const minute = ts - (ts % MINUTE);
		const level = levelOf(price, this.#baseStep);
		const key = `${minute}:${level}`;
		let cell = this.#cells.get(key);
		if (!cell) this.#cells.set(key, (cell = { minute, level, buyUsd: 0, sellUsd: 0, trades: 0 }));
		if (side === 1) cell.buyUsd += price * qty;
		else cell.sellUsd += price * qty;
		cell.trades++;
	}

	/** Extends the bar of the trade's second. */
	#addPrice(ts: number, price: number) {
		const second = ts - (ts % SECOND);
		const bar = this.#bars.get(second);
		if (bar) {
			bar.high = Math.max(bar.high, price);
			bar.low = Math.min(bar.low, price);
			bar.close = price;
		} else this.#bars.set(second, { ts: second, open: price, high: price, low: price, close: price });
	}

	drain(): { bars: Bar[]; cells: Cell[] } {
		const result = { bars: [...this.#bars.values()], cells: [...this.#cells.values()] };
		this.#bars.clear();
		this.#cells.clear();
		return result;
	}
}
