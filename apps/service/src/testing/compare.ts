import type { Trade } from '@tapelog/core';
import type { Storage } from '../storage/index.ts';

/** Segments, bars and level volumes of market 0 up to endTs, for comparing two ways of storing the same trades. */
export const dumpStored = (storage: Storage, endTs: number) => ({
  segments: storage.segments
    .list(0)
    .map(({ firstId, lastId, toTs }) => ({ firstId, lastId, toTs })),
  bars: storage.bars.range(0, 0, endTs + 1),
  volumes: storage.bars
    .volumes(0, 0, endTs + 60_000, 1)
    .map((v) => [v.level, v.buyUsd.toFixed(2), v.sellUsd.toFixed(2), v.trades]),
});

/** Series whose aftermath is known by endTs, except those that start near a join, where the first series is lost. */
export const settledSeries = (storage: Storage, joins: Trade[], endTs: number) =>
  storage.series
    .since(0, 0)
    .filter(
      (s) => s.knownTs < endTs - 400_000 && joins.every((t) => Math.abs(s.startTs - t.ts) > 500),
    )
    .map(({ sizeRank, efficiency, ...row }) =>
      JSON.stringify({
        ...row,
        sizeRank: Math.round(sizeRank!),
        hasEfficiency: efficiency !== null,
      }),
    );
