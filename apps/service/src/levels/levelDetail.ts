import type { LevelDetail, Market, VisitRow } from '@tapelog/contracts';
import { MAX_LAG_MS, levelHistory } from '@tapelog/core';
import type { Storage } from '../storage/index.ts';
import type { BarCache } from './BarCache.ts';
import type { LevelQuery } from './types.ts';

/** Visits of one level, newest first, and its largest series. */
export function levelDetail(
  storage: Pick<Storage, 'series' | 'segments'>,
  cache: BarCache,
  market: Market,
  level: number,
  { fromTs, toTs, step, xBps, horizonMs }: LevelQuery,
): LevelDetail {
  const { visits, reactions } = levelHistory(
    cache.parts(market.id, fromTs, toTs + horizonMs + MAX_LAG_MS),
    step,
    xBps,
    horizonMs,
  );
  const lastTs = storage.segments.list(market.id).at(-1)?.toTs ?? 0;
  return {
    visits: visits
      .filter((visit) => visit.level === level && visit.ts < toTs)
      .map((visit): VisitRow => ({
        ts: visit.ts,
        price: visit.price,
        approach: visit.approach,
        result: reactions.get(visit)?.result ?? (visit.ts + horizonMs < lastTs ? 'unknown' : null),
      }))
      .reverse(),
    series: storage.series.largestAt(market.id, fromTs, toTs, step, level),
  };
}
