import type { Trade } from '@tapelog/core';

/** A trade in the stream and in recentTrades. B: the aggressor bought, A: the aggressor sold (checked live). */
export type RawTrade = { side: 'A' | 'B'; px: string; sz: string; time: number; tid: number };

/** Sizes are in coins. */
export const parseTrade = ({ side, px, sz, time, tid }: RawTrade): Trade => ({
	id: tid,
	ts: time,
	price: Number(px),
	qty: Number(sz),
	side: side === 'B' ? 1 : -1,
});

/** Trades of a stream message, none for the subscription answer and pongs. */
export function readTrades(text: string): Trade[] {
	const message = JSON.parse(text) as { channel: string; data: unknown };
	return message.channel === 'trades' ? (message.data as RawTrade[]).map(parseTrade) : [];
}
