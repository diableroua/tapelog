import { HOUR } from '@tapelog/core';
import type { Storage } from '../storage/index.ts';
import { movesOf } from './listMarks.ts';

/** The last price is needed 61 min after a mark, a hole there is at most 1 h long and is tried until 24 h after it. */
export const KEEP_AFTER_MS = 27 * HOUR;

interface Cleaning {
  nowTs: number;
  /** The cleaning deletes the prices before this once the results are kept. */
  deleteBefore: number;
}

/**
 * Keeps the results of marks for good before a cleaning deletes prices. One with an unknown move stays open until its
 * prices may go: the clock can be wrong for a while, and the missing price still come.
 */
export function keepResults(
  { marks, bars, transaction }: Pick<Storage, 'marks' | 'bars' | 'transaction'>,
  market: number,
  { nowTs, deleteBefore }: Cleaning,
): void {
  transaction(() => {
    for (const mark of marks.unkept(market, nowTs - KEEP_AFTER_MS)) {
      const moves = movesOf(bars, mark);
      if (mark.ts <= deleteBefore || !moves.includes(null)) marks.keep(mark.id, moves);
    }
  });
}
