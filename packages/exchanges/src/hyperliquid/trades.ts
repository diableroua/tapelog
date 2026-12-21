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

type Message = { channel: string; data: unknown };

/** True for the answer to a subscription. A coin that does not exist gets no answer at all (checked 2026-12-21). */
export const isSubscriptionAnswer = (text: string) => (JSON.parse(text) as Message).channel === 'subscriptionResponse';

/** Trades of a stream message, none for the subscription answer and pongs. Throws on an error message. */
export function readTrades(text: string): Trade[] {
	const { channel, data } = JSON.parse(text) as Message;
	if (channel === 'error') throw new Error(`Hyperliquid: ${String(data)}`);
	return channel === 'trades' ? (data as RawTrade[]).map(parseTrade) : [];
}
