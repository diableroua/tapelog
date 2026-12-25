import type { LevelRow, Market } from '@tapelog/contracts';
import { MAX_LAG_MS, levelHistory } from '@tapelog/core';
import type { Storage } from '../storage/index.ts';
import type { BarCache } from './BarCache.ts';
import type { LevelQuery } from './types.ts';

const NO_HISTORY = { visits: 0, held: 0, broken: 0, lastVisitTs: null, largest: null };

/** Every level traded in the period, from the highest. */
export function levelRows(
  storage: Pick<Storage, 'bars' | 'series'>,
  cache: BarCache,
  market: Market,
  query: LevelQuery,
): LevelRow[] {
  const { fromTs, toTs, step, xBps, horizonMs } = query;
  const factor = Math.round(step / market.baseStep);
  const rows = new Map<number, LevelRow>();
  for (const { recentUsd, ...volume } of storage.bars.volumes(market.id, fromTs, toTs, factor)) {
    const recentShare = recentUsd / (volume.buyUsd + volume.sellUsd);
    rows.set(volume.level, { ...volume, price: volume.level * step, recentShare, ...NO_HISTORY });
  }
  const { visits, reactions } = levelHistory(
    cache.parts(market.id, fromTs, toTs + horizonMs + MAX_LAG_MS),
    step,
    xBps,
    horizonMs,
  );
  for (const visit of visits) {
    if (visit.ts >= toTs) break; // later bars only decide earlier visits
    const row = rows.get(visit.level);
    if (!row) continue;
    row.visits++;
    row.lastVisitTs = visit.ts;
    const result = reactions.get(visit)?.result;
    if (result === 'held') row.held++;
    if (result === 'broken') row.broken++;
  }
  for (const { level, ...largest } of storage.series.largestByLevel(
    market.id,
    fromTs,
    toTs,
    step,
  )) {
    const row = rows.get(level);
    if (row) row.largest = largest;
  }
  return [...rows.values()];
}
