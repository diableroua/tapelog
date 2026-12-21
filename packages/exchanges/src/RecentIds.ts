import type { Trade } from '@tapelog/core';
import type { StreamHandlers } from './types.ts';

/**
 * Live trades of an exchange whose ids are not ordered, so they cannot show a gap: only a new connection can.
 * Drops trades sent again, by a resend or by the snapshot that comes with a subscription.
 */
export class RecentIds {
	#onTrade: StreamHandlers['onTrade'];
	#lastTs = -Infinity;
	/** Ids of the trades at lastTs. */
	#ids = new Set<Trade['id']>();
	#isNext = false;

	constructor(onTrade: StreamHandlers['onTrade']) {
		this.#onTrade = onTrade;
	}

	/** Call on every connection: trades may have been missed before the next one. */
	reconnect() {
		this.#isNext = false;
	}

	/** Passes the trade on unless it is older than the last one or was already seen in the same millisecond. */
	push(trade: Trade) {
		if (trade.ts < this.#lastTs || (trade.ts === this.#lastTs && this.#ids.has(trade.id))) return;
		if (trade.ts > this.#lastTs) {
			this.#lastTs = trade.ts;
			this.#ids.clear();
		}
		this.#ids.add(trade.id);
		const isNext = this.#isNext;
		this.#isNext = true;
		this.#onTrade(trade, isNext);
	}
}
