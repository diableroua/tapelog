import { DAY, MINUTE, dayStart, isoDay } from '@tapelog/core';
import type { Hole } from '../types.ts';
import type { BinanceTrade } from './types.ts';

const BATCH = 20_000;
/** A shorter hole loads faster through REST than from a daily archive. */
const ARCHIVE_MIN_MS = 30 * MINUTE;

export type Sources = {
	readDay: (day: string) => Promise<Iterable<BinanceTrade> | undefined>;
	tradesFrom: (id: number) => Promise<BinanceTrade[]>;
	/** The first trades at or after a time. */
	tradesSince: (ts: number) => Promise<BinanceTrade[]>;
	/** How far back REST finds trades. */
	restDepthMs: number;
	now: () => number;
};

const missing = (from: number, to: number) => new Error(`Missing trades ${from}–${to}`);

/** Takes closed days from archives and the rest from REST, checking that ids follow one another. */
export async function* loadHole({ after, fromTs, before }: Hole, sources: Sources): AsyncGenerator<BinanceTrade[]> {
	const endId = before.id as number;
	let nextId = after && (after.id as number) + 1;
	let ts = after?.ts ?? fromTs;
	/** Days without an archive were passed while looking for the first trade. */
	let isSkipped = false;
	let missingDay: string | undefined;

	/** True when the trade belongs to the hole. */
	const take = (trade: BinanceTrade) => {
		// Only the very first trade of a ticker proves that there was nothing on the passed days.
		if (isSkipped && trade.id > 1) throw new Error('Binance has no archive for this history');
		isSkipped = false;
		if (trade.id >= endId || (nextId !== undefined && trade.id < nextId)) return false;
		if (nextId !== undefined && trade.id > nextId) throw missing(nextId, trade.id - 1);
		nextId = trade.id + 1;
		ts = trade.ts;
		return true;
	};

	while (nextId === undefined ? ts < before.ts : nextId < endId) {
		const nextDay = dayStart(ts) + DAY;
		const isClosed = nextDay <= dayStart(sources.now());
		const isLong = Math.min(nextDay, before.ts) - ts >= ARCHIVE_MIN_MS;
		const isInRest = sources.now() - ts < sources.restDepthMs;
		const name = isoDay(ts);
		const isArchived = isClosed && name !== missingDay && (isLong || !isInRest || nextId === undefined);
		const day = isArchived ? await sources.readDay(name) : undefined;
		if (isArchived && !day) missingDay = name;
		if (day) {
			let batch: BinanceTrade[] = [];
			for (const trade of day) {
				if (!take(trade)) continue;
				batch.push(trade);
				if (batch.length < BATCH) continue;
				yield batch;
				batch = [];
			}
			if (batch.length) yield batch;
			// The day includes the end of the hole, so reading it again would not help.
			if (nextId !== undefined && nextId < endId && before.ts < nextDay) throw missing(nextId, endId - 1);
			ts = Math.max(ts, Math.min(nextDay, before.ts));
		} else if (nextId === undefined && !isInRest) {
			isSkipped = true;
			ts = nextDay;
		} else {
			const trades = await (nextId === undefined ? sources.tradesSince(ts) : sources.tradesFrom(nextId));
			if (!trades.length) throw new Error('Binance returned no trades');
			const found = trades.filter(take);
			if (!found.length && nextId !== undefined) throw missing(nextId, endId - 1);
			if (!found.length) return; // the ticker had not traded before the hole ended
			yield found;
		}
	}
}
