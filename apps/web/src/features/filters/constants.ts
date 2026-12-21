import type { Filters } from './types';

export const RANGES_PCT = [0, 0.5, 1, 2, 5];
export const REACTIONS_BPS = [10, 20, 40, 80];
export const HORIZONS_MIN = [5, 15, 60];
/** Index of the step offered first: about 0.1% of price. */
export const DEFAULT_STEP_INDEX = 2;

/** Everything but the view, which depends on what is recorded. */
export const DEFAULT_FILTERS: Omit<Filters, 'view'> = {
	markets: {},
	period: { name: '24h' },
	rangePct: 0,
	xBps: 20,
	horizonMin: 60,
	/** Labels are an optional tool the user turns on. */
	labels: false,
};
