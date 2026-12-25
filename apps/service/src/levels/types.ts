export interface LevelQuery {
  fromTs: number;
  toTs: number;
  step: number;
  xBps: number;
  horizonMs: number;
}

/**
 * A query is recent for this long: twice the longest poll of the interface (a week every 20 s) and some more.
 * Markets and period starts asked for within it keep their bars.
 */
export const RECENT_MS = 60_000;
