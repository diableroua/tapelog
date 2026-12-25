import type { Interval, Market } from '@tapelog/contracts';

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

/**
 * The levels of one market of a view, the details of one level, or the markets whose bars a worker keeps.
 * `reference` is the market a column is aligned to, none for the reference itself. `offline` and `nowTs`: see levelColumn.
 * A detail that is not `isCached` reads its bars without keeping them: its market has no worker that keeps it.
 */
export type Task =
  | { kind: 'keep'; kept: number[] }
  | ({ query: LevelQuery } & (
      | {
          kind: 'column';
          market: Market;
          reference: number | undefined;
          offline: Interval[];
          nowTs: number;
        }
      | { kind: 'detail'; market: Market; level: number; isCached: boolean }
    ));

/** Messages between LevelReader and its workers. */
export type Job = Task & { id: number };
export type Answer = { id: number; result: unknown } | { id: number; error: string };
