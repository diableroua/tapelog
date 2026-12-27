import { HOUR } from '@tapelog/core';
import type { Storage } from '../storage/index.ts';
import { movesOf } from './listMarks.ts';

/** The last price is needed 61 min after a mark, a hole there is at most 1 h long and is tried until 24 h after it. */
export const KEEP_AFTER_MS = 27 * HOUR;

/** Keeps the moves of marks that can no longer change, for good: their prices can be deleted after this. */
export function keepResults(
  { marks, bars, transaction }: Pick<Storage, 'marks' | 'bars' | 'transaction'>,
  market: number,
  nowTs: number,
): void {
  transaction(() => {
    for (const mark of marks.unkept(market, nowTs - KEEP_AFTER_MS))
      marks.keep(mark.id, movesOf(bars, mark));
  });
}
