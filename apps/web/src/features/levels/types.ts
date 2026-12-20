import type { Period } from '../../lib';

export type LevelQuery = {
	market: number;
	period: Period;
	step: number;
	xBps: number;
	horizonMin: number;
};
