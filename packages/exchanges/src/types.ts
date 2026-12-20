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
	/** isNext is true when no trade was missed since the previous one of this symbol. Duplicates are not passed on. */
	onTrade: (symbol: string, trade: Trade, isNext: boolean) => void;
	onState: (isConnected: boolean) => void;
};

/**
 * Everything the terminal needs from an exchange. Only the connector knows addresses, limits,
 * message formats and how trade ids show that something is missing.
 */
export interface Exchange {
	/** Keeps a live stream open until the returned function is called. */
	openStream(symbols: string[], handlers: StreamHandlers): () => void;
	/** All trades of the hole in order, in batches. Throws when any of them cannot be loaded. */
	loadHole(symbol: string, hole: Hole): AsyncIterable<Trade[]>;
	/** Trades of a closed UTC day, undefined when the exchange has not published it. */
	readDay(symbol: string, day: string): Promise<Iterable<Trade> | undefined>;
}
