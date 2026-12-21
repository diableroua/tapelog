import type { Instrument, Ticker } from '@tapelog/contracts';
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
	 * isNext is true when no trade was missed since the previous one: with consecutive ids when the id follows,
	 * with unordered ids for every trade but the first on a connection. Duplicates are not passed on.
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
	/** Tickers that trade now, quoted in dollars or dollar stablecoins, the most traded first. */
	listTickers(): Promise<Ticker[]>;
	/** Keeps a live stream open until the returned function is called. */
	openStream(instrument: Instrument, handlers: StreamHandlers): () => void;
	/** All trades of the hole in order, in batches. Throws when any of them cannot be loaded. */
	loadHole(instrument: Instrument, hole: Hole): AsyncIterable<Trade[]>;
	/** Trades of a closed UTC day, undefined when the exchange has not published it. */
	readDay(instrument: Instrument, day: string): Promise<Iterable<Trade> | undefined>;
}
