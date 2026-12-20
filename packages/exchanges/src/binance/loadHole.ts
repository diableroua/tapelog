import { DAY, MINUTE, dayStart, isoDay } from '@tapelog/core';
import type { Hole } from '../types.ts';
import type { BinanceTrade } from './types.ts';

const BATCH = 20_000;
/** A shorter hole loads faster through REST than from a daily archive. */
const ARCHIVE_MIN_MS = 30 * MINUTE;

export type Sources = {
	readDay: (day: string) => Promise<Iterable<BinanceTrade> | undefined>;
	tradesFrom: (id: number) => Promise<BinanceTrade[]>;
	now: () => number;
};

/** Takes closed days from archives and the rest from REST, checking that ids follow one another. */
export async function* loadHole({ after, fromTs, before }: Hole, sources: Sources): AsyncGenerator<BinanceTrade[]> {
	const endId = before.id as number;
	let nextId = after && (after.id as number) + 1;
	let ts = after?.ts ?? fromTs;

	/** True when the trade belongs to the hole. */
	const take = (trade: BinanceTrade) => {
		if (trade.id >= endId || (nextId !== undefined && trade.id < nextId)) return false;
		if (nextId !== undefined && trade.id > nextId) throw new Error(`Missing trades ${nextId}–${trade.id - 1}`);
		nextId = trade.id + 1;
		ts = trade.ts;
		return true;
	};

	while (nextId === undefined || nextId < endId) {
		const nextDay = dayStart(ts) + DAY;
		const isClosed = nextDay <= dayStart(sources.now());
		const isLong = Math.min(nextDay, before.ts) - ts >= ARCHIVE_MIN_MS;
		const day = isClosed && (isLong || nextId === undefined) ? await sources.readDay(isoDay(ts)) : undefined;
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
			ts = Math.max(ts, Math.min(nextDay, before.ts));
		} else {
			if (nextId === undefined) throw new Error(`No Binance archive for ${isoDay(ts)}`);
			const trades = await sources.tradesFrom(nextId);
			if (!trades.length) throw new Error('Binance returned no trades');
			yield trades.filter(take);
		}
	}
}
