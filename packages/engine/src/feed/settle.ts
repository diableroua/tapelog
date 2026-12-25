import type { SeriesRow } from '@tapelog/contracts';
import { HOUR, SECOND, aftermath, type Bar } from '@tapelog/core';
import type { SettledRow, Storage } from '../storage/index.ts';

/** After this time nothing about a series can change. */
const SETTLE_MS = 301_000;
/** How far back unsettled series are looked for. Longer than SETTLE_MS, so that each is seen once it is final. */
export const SETTLE_LOOKBACK_MS = 310_000;
/** Bars before the series that its first value may need. */
const LEAD_MS = 11_000;

type Stores = Pick<Storage, 'series' | 'bars'>;

/** Series further apart than this are settled with separate reads, so that old ones do not read all bars between. */
const MAX_GROUP_MS = HOUR;

function withAftermath(row: SeriesRow, bars: Bar[], now: number): SeriesRow {
  const { retention, revertedTs } = aftermath(row, bars, now);
  const [ret10, ret60, ret300] = retention as [number | null, number | null, number | null];
  return { ...row, ret10, ret60, ret300, revertedTs: row.label === 'pushed' ? revertedTs : null };
}

const isChanged = (row: SeriesRow, next: SeriesRow) =>
  (['ret10', 'ret60', 'ret300', 'revertedTs'] as const).some((field) => next[field] !== row[field]);

function settleGroup(
  { bars: store }: Stores,
  market: number,
  rows: SeriesRow[],
  now: number,
): SettledRow[] {
  const toTs = Math.min(now, rows.at(-1)!.knownTs + SETTLE_MS + SECOND);
  const bars = store.range(market, rows[0]!.knownTs - LEAD_MS, toTs);
  const changed: SettledRow[] = [];
  let start = 0;
  for (const row of rows) {
    while (start < bars.length && bars[start]!.ts < row.knownTs - LEAD_MS) start++;
    let end = start;
    while (end < bars.length && bars[end]!.ts <= row.knownTs + SETTLE_MS) end++;
    const next = withAftermath(row, bars.slice(start, end), now);
    const settled = now >= row.knownTs + SETTLE_MS;
    if (settled || isChanged(row, next)) changed.push({ ...next, settled });
  }
  return changed;
}

/** Fills in what happened after series of [fromTs, toTs), as known by `now`. Returns the changed rows. */
export function settle(
  storage: Stores,
  market: number,
  fromTs: number,
  now: number,
  toTs = now,
): SeriesRow[] {
  const changed: SettledRow[] = [];
  let group: SeriesRow[] = [];
  const finish = () => {
    if (group.length) changed.push(...settleGroup(storage, market, group, now));
    group = [];
  };
  for (const row of storage.series.unsettled(market, fromTs, toTs)) {
    if (group.length && row.knownTs - group[0]!.knownTs > MAX_GROUP_MS) finish();
    group.push(row);
  }
  finish();
  if (changed.length) storage.series.saveAftermath(changed);
  return changed.map(({ settled: _, ...row }) => row);
}
