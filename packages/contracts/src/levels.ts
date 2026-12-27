import type { SeriesRow } from './series.ts';
import type { Interval } from './status.ts';

export interface LevelRow {
  level: number;
  price: number;
  buyUsd: number;
  sellUsd: number;
  trades: number;
  /** Share of the level volume traded in the second half of the period, 0–1. */
  recentShare: number;
  visits: number;
  held: number;
  broken: number;
  lastVisitTs: number | null;
  largest: { usd: number; side: 1 | -1; label: SeriesRow['label'] } | null;
}

export interface VisitRow {
  ts: number;
  price: number;
  approach: 1 | -1;
  /** null until it is decided, unknown when the needed trades are missing. */
  result: 'held' | 'broken' | 'none' | 'unknown' | null;
}

/** GET /api/level */
export interface LevelDetail {
  visits: VisitRow[];
  series: SeriesRow[];
}

/** Levels of one market. Its level minus `shift` is the reference market's level at the same price. */
export interface LevelColumn {
  market: number;
  /** null when the market cannot be compared with the reference: it is left out of the summary. */
  shift: number | null;
  /** Median of the market's price minus the reference price, null without common seconds. */
  offset: number | null;
  rows: LevelRow[];
  /** Where the stored data of the market begins, null when nothing is stored. The time before it was not recorded. */
  dataFromTs: number | null;
  /**
   * Parts of the period up to now without stored data, in time order, all after `dataFromTs`. After the market's last stored trade only the
   * time without a connection is included: while connected it may just be quiet. Its rows, and so the summary, lack
   * the volume of these parts.
   */
  gaps: Interval[];
  /** False when the time before `dataFromTs` and the gaps cover the whole period up to now, without a trade in it. */
  isRecorded: boolean;
  /**
   * The time before `dataFromTs` and the gaps add up to more than 5 min in the period: the volume is a partial sum,
   * and the market does not confirm. Shorter gaps are still listed in `gaps`.
   */
  isIncomplete: boolean;
}

/** Volume of the aligned columns at one level of the reference market. */
export interface SummaryRow {
  level: number;
  price: number;
  buyUsd: number;
  sellUsd: number;
  /** Markets whose volume here is at or above their confirmation threshold, in column order. */
  confirmedBy: number[];
}

/** GET /api/levels?markets=: the first market is the reference. Summary rows from the highest. */
export interface LevelsView {
  columns: LevelColumn[];
  summary: SummaryRow[];
}
