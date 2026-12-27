import type {
  Interval,
  LevelColumn,
  LevelRow,
  LevelsView,
  Market,
  SummaryRow,
} from '@tapelog/contracts';
import {
  DEFAULTS,
  alignShift,
  areShortHoles,
  confirmThreshold,
  type Alignment,
} from '@tapelog/core';
import { gapsOf, unrecordedIn, type Storage } from '../storage/index.ts';
import type { BarCache } from './BarCache.ts';
import { levelRows } from './levelRows.ts';
import type { LevelQuery } from './types.ts';

type Reader = Pick<Storage, 'bars' | 'series' | 'segments'>;

const REFERENCE: Alignment = { offset: 0, shift: 0 };

const lengthOf = (spans: Interval[]) =>
  spans.reduce((sum, { fromTs, toTs }) => sum + toTs - fromTs, 0);

const volumeOf = (row: LevelRow) => row.buyUsd + row.sellUsd;

/** Alignment by the close differences over the period, checked against the reference's last common price. */
function align(
  storage: Reader,
  reference: number,
  market: number,
  { fromTs, toTs, step }: LevelQuery,
) {
  const diffs = storage.bars.closeDiffs(reference, market, fromTs, toTs);
  const price = diffs.at(-1)?.refClose ?? 0; // without common seconds there is no offset to check
  return alignShift(
    diffs.map((row) => row.diff),
    step,
    price,
    DEFAULTS.maxOffsetShare,
  );
}

/**
 * Levels of a market, aligned to the reference market unless it is the reference itself. `offline`: spans without
 * a connection since its last stored trade, see gapsOf.
 */
export function levelColumn(
  storage: Reader,
  cache: BarCache,
  market: Market,
  reference: number | undefined,
  query: LevelQuery,
  offline: Interval[],
  nowTs: number,
): LevelColumn {
  const { fromTs, toTs } = query;
  const segments = storage.segments.list(market.id);
  const gaps = gapsOf(segments, fromTs, toTs, offline, nowTs);
  const missing = [...unrecordedIn(segments, fromTs, toTs, nowTs), ...gaps];
  const rows = levelRows(storage, cache, market, query);
  return {
    market: market.id,
    ...(reference === undefined ? REFERENCE : align(storage, reference, market.id, query)),
    rows,
    dataFromTs: segments[0]?.fromTs ?? null,
    gaps,
    // A single trade between two missing times takes no time, but was recorded.
    isRecorded: rows.length > 0 || lengthOf(missing) < Math.min(toTs, nowTs) - fromTs,
    isIncomplete: !areShortHoles(missing),
  };
}

/**
 * Volume of the aligned columns by reference level, from the highest. An incomplete column adds its volume, but
 * does not confirm: its levels lack volume, so its threshold and shares are not comparable. 5 min or less without
 * data in total lack too little to matter.
 */
function summarize(columns: LevelColumn[], step: number): SummaryRow[] {
  const summary = new Map<number, SummaryRow>();
  for (const { market, shift, rows, isIncomplete } of columns) {
    if (shift === null) continue;
    const threshold = isIncomplete
      ? Infinity
      : (confirmThreshold(rows.map(volumeOf), DEFAULTS.confirmPct) ?? Infinity);
    for (const row of rows) {
      const level = row.level - shift;
      const total = summary.get(level) ?? {
        level,
        price: level * step,
        buyUsd: 0,
        sellUsd: 0,
        confirmedBy: [],
      };
      summary.set(level, total);
      total.buyUsd += row.buyUsd;
      total.sellUsd += row.sellUsd;
      if (volumeOf(row) >= threshold) total.confirmedBy.push(market);
    }
  }
  return [...summary.values()].sort((a, b) => b.level - a.level);
}

/** The columns and their sum aligned to the first column, the reference. */
export const levelsView = (columns: LevelColumn[], step: number): LevelsView => ({
  columns,
  summary: summarize(columns, step),
});
