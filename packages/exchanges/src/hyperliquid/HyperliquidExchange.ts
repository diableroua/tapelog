import type { Instrument } from '@tapelog/contracts';
import type { Trade } from '@tapelog/core';
import { HoleCursor, recentTrades } from '../HoleCursor.ts';
import { openSocket } from '../openSocket.ts';
import { RecentIds } from '../RecentIds.ts';
import type { Exchange, Hole, StreamHandlers, TradePoint } from '../types.ts';
import { HyperliquidInfo } from './info.ts';
import { toTickers, type RawMeta } from './tickers.ts';
import { isSubscriptionAnswer, parseTrade, readTrades, type RawTrade } from './trades.ts';

const STREAM = 'wss://api.hyperliquid.xyz/ws';
const PING = '{"method":"ping"}';
const NO_HISTORY = 'Hyperliquid keeps no trade history';

/**
 * Main Hyperliquid perpetuals, settled in USDC. Trade ids are not ordered, and there is no history beyond the last
 * 10 trades, so only a hole that short is filled. Everything before the first recorded trade stays missing.
 */
export class HyperliquidExchange implements Exchange {
	readonly name = 'Hyperliquid';
	readonly type = 'usdm';
	#info = new HyperliquidInfo();

	async listTickers() {
		return toTickers(await this.#info.post<RawMeta>({ type: 'metaAndAssetCtxs' }));
	}

	openStream({ symbol }: Instrument, { onState, ...handlers }: StreamHandlers, after?: TradePoint) {
		const recent = new RecentIds(handlers, after);
		const subscribe = JSON.stringify({ method: 'subscribe', subscription: { type: 'trades', coin: symbol } });
		let isSubscribing = false;
		return openSocket(STREAM, {
			onState,
			ping: PING,
			isSubscribed: isSubscriptionAnswer,
			onOpen: (send) => {
				isSubscribing = true;
				send(subscribe);
			},
			onMessage: (text) => {
				const trades = readTrades(text);
				if (trades.length === 0) return;
				// The first trades after a subscription are a snapshot of the last 30, some of them passed on already.
				if (isSubscribing) recent.snapshot(trades);
				else for (const trade of trades) recent.push(trade);
				isSubscribing = false;
			},
		});
	}

	/** Throws one error for every hole the latest trades do not cover, the history of a new ticker too. */
	async *loadHole({ symbol }: Instrument, hole: Hole) {
		const latest = await this.#info.post<RawTrade[]>({ type: 'recentTrades', coin: symbol });
		const cursor = new HoleCursor(hole, this.name);
		let batches: Trade[][];
		try {
			// Newest first in the answer. Reversed, trades of one millisecond are in the order of the stream.
			batches = [...cursor.take(recentTrades(latest.map(parseTrade).reverse()))];
		} catch (cause) {
			throw new Error(NO_HISTORY, { cause });
		}
		yield* batches;
	}
}
