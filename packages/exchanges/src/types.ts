import type { Instrument, MarketType, Ticker } from '@tapelog/contracts';
import type { Trade } from '@tapelog/core';

export type TradePoint = Pick<Trade, 'id' | 'ts'>;

/** Missing trades between two stored ones. */
export type Hole = {
	/** The last trade before the hole. Without it history starts at fromTs. */
	after: TradePoint | undefined;
	fromTs: number;
	/** The first trade after the hole. */
	before: TradePoint;
};

export type StreamHandlers = {
	/**
	 * isNext is true when no trade was missed since the previous one. Duplicates are not passed on.
	 * - Consecutive ids (Binance, OKX): the trade's id is the previous id + 1.
	 * - Unordered ids (Bybit, Hyperliquid): the trade came on the same connection as the previous one,
	 *   so the first trade of every new connection is not next.
	 */
	onTrade: (trade: Trade, isNext: boolean) => void;
	onState: (isConnected: boolean) => void;
};

/**
 * Everything the terminal needs from one type of market on an exchange. Only the connector knows addresses,
 * limits, message formats, units of size and how trade ids show that something is missing.
 */
export interface Exchange {
	readonly name: string;
	readonly type: MarketType;
	/** Tickers that trade now, quoted in dollars or dollar stablecoins, the most traded first. */
	listTickers(): Promise<Ticker[]>;
	/**
	 * Keeps a live stream open until the returned function is called. `after` is the last stored trade. A connector
	 * whose stream starts with past trades (a subscription snapshot or a REST bridge) must not pass that trade or
	 * the ones before it again, and may pass the first new trade as next when its list reaches back past `after`.
	 * Connectors with consecutive ids can ignore it: the first trade is never next there.
	 */
	openStream(instrument: Instrument, handlers: StreamHandlers, after?: TradePoint): () => void;
	/** All trades of the hole in order, in batches. Throws when any of them cannot be loaded. */
	loadHole(instrument: Instrument, hole: Hole): AsyncIterable<Trade[]>;
}
