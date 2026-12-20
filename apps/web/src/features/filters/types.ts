import type { Period } from '../../lib';

export type Filters = {
	market: number;
	period: Period;
	/** Level step in USD. */
	step: number;
	/** Levels shown on each side of the current price, percent. 0 shows all. */
	rangePct: number;
	/** Size of a level reaction and the time given to it. */
	xBps: number;
	horizonMin: number;
	/** 0 means no limit besides the one of the tape itself. */
	minUsd: number;
};
