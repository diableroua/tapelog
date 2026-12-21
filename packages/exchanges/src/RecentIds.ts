import { MINUTE, isoTime, type Trade } from '@tapelog/core';
import type { StreamHandlers, TradePoint } from './types.ts';

/**
 * How long ids are kept behind the last trade. Bybit's latest trades from REST reach back 20-60 s, a Hyperliquid
 * snapshot about 20 s, and a resend comes within seconds: two minutes cover them all with a margin, and memory stays
 * within the trades of two minutes.
 */
const KEEP_MS = 2 * MINUTE;

/**
 * Live trades of an exchange whose ids are not ordered, so they cannot show a gap: only a new connection can.
 * Drops trades sent again, by a resend or by a snapshot of the latest trades. A snapshot that reaches back past the
 * last trade proves that nothing was missed, so the trades after it are next.
 */
export class RecentIds {
	#onTrade: StreamHandlers['onTrade'];
	#last: TradePoint | undefined;
	/** Times of the passed trades no older than KEEP_MS before the last one, by id, oldest first. */
	#times = new Map<Trade['id'], number>();
	/** Time of the first trade after a possible loss: unknown older trades belong to the hole it starts. */
	#sinceTs = -Infinity;
	/** Nothing was missed since the last trade on this connection. */
	#isConnected = false;
	/** A trade was missed on this connection. */
	#isLost = false;

	/**
	 * `after` is the last stored trade. Trades up to it are dropped, and a snapshot that reaches back past it proves
	 * that nothing was missed since.
	 */
	constructor(onTrade: StreamHandlers['onTrade'], after?: TradePoint) {
		this.#onTrade = onTrade;
		if (!after) return;
		this.#remember(after);
		this.#sinceTs = after.ts;
	}

	/** Call on every connection that does not start with a snapshot: trades may have been missed before the next one. */
	reconnect() {
		this.#isConnected = false;
	}

	/** Passes the trade on unless it was already seen or is older than the last one. */
	push(trade: Trade) {
		if (this.#times.has(trade.id)) return;
		if (this.#last && trade.ts < this.#last.ts) {
			// A new connection may resend trades from before the hole that its first trade starts.
			if (this.#isConnected) this.#lose(trade, 'came after a later trade');
			return;
		}
		this.#pass(trade);
	}

	/**
	 * The latest trades, oldest first, that a new connection starts with. Call instead of reconnect. A list loses
	 * trades only at its old end and keeps the order of the stream within a millisecond, so when it has the last
	 * trade, the trades after it are all that followed.
	 */
	snapshot(trades: Trade[]) {
		const last = this.#last;
		const lastAt = last ? trades.findIndex((trade) => trade.id === last.id) : -1;
		if (lastAt >= 0) {
			this.#isConnected = true;
			const missed = trades.slice(0, lastAt).filter((trade) => this.#isMissed(trade));
			for (const trade of missed) this.#lose(trade, 'was never received');
			for (const trade of trades.slice(lastAt + 1)) this.push(trade);
			return;
		}
		// The oldest millisecond may be cut, so only an older first trade shows that the list should have the last one.
		if (last && trades.length > 0 && trades[0]!.ts < last.ts) {
			console.error(`Trades since ${isoTime(trades[0]!.ts)} lack trade ${last.id} of ${isoTime(last.ts)}`);
		}
		this.reconnect();
		// Without the last trade, trades of its millisecond may have come before it and be stored already. The hole
		// that the next trade starts is loaded from the last trade's id, so it has those that came after.
		for (const trade of trades) if (!last || trade.ts > last.ts) this.push(trade);
	}

	/** True for a trade before the last one that should have been passed on and was not. */
	#isMissed({ id, ts }: Trade): boolean {
		return !this.#times.has(id) && ts > this.#sinceTs && ts >= this.#last!.ts - KEEP_MS;
	}

	/** It is not stored: trades after it are. The next trade starts a hole, so that the loader checks the time after it. */
	#lose(trade: Trade, why: string) {
		console.error(`Trade ${trade.id} of ${isoTime(trade.ts)} ${why}, last ${isoTime(this.#last!.ts)}: not stored`);
		this.#isLost = true;
	}

	#pass(trade: Trade) {
		const isNext = this.#isConnected && !this.#isLost;
		if (!isNext) this.#sinceTs = trade.ts;
		this.#isConnected = true;
		this.#isLost = false;
		this.#remember(trade);
		this.#onTrade(trade, isNext);
	}

	#remember({ id, ts }: TradePoint) {
		this.#last = { id, ts };
		this.#times.set(id, ts);
		for (const [oldId, oldTs] of this.#times) {
			if (oldTs >= ts - KEEP_MS) break;
			this.#times.delete(oldId);
		}
	}
}
