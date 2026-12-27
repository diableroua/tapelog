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
  /** Time reached in filling a gap or ranking the series after it, null when nothing is going on. */
  loadingTs: number | null;
  error: string | null;
  /** Where the stored data begins, null when nothing is stored. The time before it was not recorded. */
  dataFromTs: number | null;
  /** Every part without stored data after `dataFromTs` up to now, in time order, by the rule of `LevelColumn.gaps`. */
  gaps: Interval[];
}

/** One message of /api/stream. */
export interface LiveUpdate {
  status: Status[];
  series: SeriesRow[];
}
