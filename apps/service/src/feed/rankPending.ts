import type { RankEntry, Storage } from '../storage/index.ts';
import { type MarketRanker, rankerAt } from './MarketRanker.ts';

/** Takes about 0.1 s. */
const BATCH = 10_000;

const keyOf = ({ knownTs, side }: Pick<RankEntry, 'knownTs' | 'side'>) => `${knownTs}:${side}`;

/**
 * Ranks series that were stored without ranks, in time order. Pauses after every batch to let live trades in.
 * The ranker it returns continues with live series: everything stored before the last step is included.
 */
export function* rankPending(storage: Storage, market: number): Generator<void, MarketRanker> {
  const segments = storage.segments.list(market);
  if (!segments.length) throw new Error('Nothing to rank');
  let fromTs = storage.ranks.firstUnrankedTs(market) ?? segments.at(-1)!.toTs + 1;
  // Every segment after a hole that is not short has its own warm-up.
  let index = Math.max(
    0,
    segments.findLastIndex((segment) => segment.fromTs <= fromTs),
  );
  const startRanker = () => rankerAt(storage, market, segments, index, fromTs);
  let ranker = startRanker();
  for (;;) {
    const entries = storage.ranks.next(market, fromTs, BATCH);
    // Both sides can have a series known at the same moment, so the last moment goes to the next batch.
    const batchEnd = entries.length < BATCH ? Number.MAX_SAFE_INTEGER : entries.at(-1)!.knownTs;
    const segmentEnd = segments[index + 1]?.fromTs ?? Number.MAX_SAFE_INTEGER;
    const toTs = Math.min(batchEnd, segmentEnd);
    const batch = { fromTs, ranker };
    storage.transaction(() => {
      const rows = new Map(
        storage.series.between(market, batch.fromTs, toTs).map((row) => [keyOf(row), row]),
      );
      for (const entry of entries) {
        if (entry.knownTs >= toTs) break;
        const row = rows.get(keyOf(entry));
        const fields = batch.ranker.rank(entry, row?.effectBps ?? 0);
        storage.ranks.saveClass(market, entry);
        if (!row) continue;
        if (fields) storage.series.saveRanks(row, fields);
        else storage.series.delete(row);
      }
    });
    if (toTs === Number.MAX_SAFE_INTEGER) return ranker;
    fromTs = toTs;
    if (toTs === segmentEnd) {
      index++;
      ranker = startRanker();
    }
    yield;
  }
}
