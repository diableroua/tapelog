import type { LevelDetail, Market } from '@tapelog/contracts';
import { levelHistory, levelOf } from '@tapelog/core';
import type { Storage } from '../storage/index.ts';
import type { LevelQuery } from './types.ts';

/** Visits of one level, newest first, and its largest series. */
export function levelDetail(
	storage: Pick<Storage, 'bars' | 'series'>,
	market: Market,
	level: number,
	{ fromTs, toTs, step, xBps, horizonMs }: LevelQuery,
): LevelDetail {
	const { visits, reactions } = levelHistory(storage.bars.range(market.id, fromTs, toTs), step, xBps, horizonMs);
	return {
		visits: visits
			.filter((visit) => visit.level === level)
			.map((visit) => ({
				ts: visit.ts,
				price: visit.price,
				approach: visit.approach,
				result: reactions.get(visit)?.result ?? null,
			}))
			.reverse(),
		series: storage.series
			.largestBetween(market.id, fromTs, toTs, level * step, (level + 1) * step)
			.filter((series) => levelOf(series.lastPrice, step) === level),
	};
}
