import type { Instrument } from '@tapelog/contracts';
import type { Trade } from '@tapelog/core';
import { HoleCursor, recentTrades } from '../HoleCursor.ts';
import type { Exchange, Hole, StreamHandlers, TradePoint } from '../types.ts';
import { HyperliquidInfo } from './info.ts';
import { toTickers, type RawMeta } from './tickers.ts';
import { TradeSocket } from './TradeSocket.ts';
import { parseTrade, type RawTrade } from './trades.ts';

const NO_HISTORY = 'Hyperliquid keeps no trade history';

/**
 * Main Hyperliquid perpetuals, settled in USDC. Trade ids are not ordered, and there is no history beyond the last
 * 10 trades, so only a hole that short is filled. Everything before the first recorded trade stays missing. All
 * coins share one WebSocket.
 */
export class HyperliquidExchange implements Exchange {
	readonly name = 'Hyperliquid';
	readonly type = 'usdm';
	#info = new HyperliquidInfo();
	#socket = new TradeSocket(async () => {
		const [{ universe }] = await this.#info.post<RawMeta>({ type: 'metaAndAssetCtxs' });
		return universe.map(({ name }) => name);
	});

	async listTickers() {
		return toTickers(await this.#info.post<RawMeta>({ type: 'metaAndAssetCtxs' }));
	}

	openStream({ symbol }: Instrument, handlers: StreamHandlers, after?: TradePoint) {
		return this.#socket.add(symbol, handlers, after);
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
