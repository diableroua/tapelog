import type { Filters } from './types';

export const RANGES_PCT = [0, 0.5, 1, 2, 5];
export const REACTIONS_BPS = [10, 20, 40, 80];
export const HORIZONS_MIN = [5, 15, 60];

export const DEFAULT_FILTERS: Filters = {
	market: 0,
	others: {},
	period: { name: '24h' },
	step: 50,
	rangePct: 0,
	xBps: 20,
	horizonMin: 60,
	minUsd: 100_000,
};
