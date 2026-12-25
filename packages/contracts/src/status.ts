import type { SeriesRow } from './series.ts';

export interface Interval {
  fromTs: number;
  toTs: number;
}

export interface Status {
  market: number;
  connected: boolean;
  lastTs: number | null;
  price: number | null;
  /** Time reached by the history loader, null when nothing is loading. */
  loadingTs: number | null;
  error: string | null;
  /**
   * Every part without stored data up to now, in time order, by the rule of `LevelColumn.gaps`; the first starts at
   * 0, before anything was recorded.
   */
  gaps: Interval[];
}

/** One message of /api/stream. */
export interface LiveUpdate {
  status: Status[];
  series: SeriesRow[];
}
