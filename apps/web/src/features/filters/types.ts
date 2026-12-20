import type { Period } from '../../lib';

/** Filters that make sense for one market only. */
export type MarketFilters = {
	/** Level step in USD. */
	step: number;
	/** 0 means no limit besides the one of the tape itself. */
	minUsd: number;
};

export type Filters = MarketFilters & {
	market: number;
	/** Filters of the markets shown before. */
	others: Record<number, MarketFilters>;
	period: Period;
	/** Levels shown on each side of the current price, percent. 0 shows all. */
	rangePct: number;
	/** Size of a level reaction and the time given to it. */
	xBps: number;
	horizonMin: number;
};
