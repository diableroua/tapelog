import type { Mark } from '@tapelog/contracts';
import { MINUTE, SECOND, toBps } from '@tapelog/core';
import type { Storage } from '../storage/index.ts';

const ENTRY_DELAY_MS = SECOND;
const HORIZONS_MS = [5, 15, 60].map((min) => min * MINUTE);
/** No price this close to the needed time means a data gap. */
const MAX_LAG_MS = 10 * SECOND;

/** Marks with the result of following them: enter 1 s later, exit at the first price after the horizon. */
export function listMarks(
  { marks, bars }: Pick<Storage, 'marks' | 'bars'>,
  market: number,
): Mark[] {
  const barAt = (ts: number) => {
    const bar = bars.next(market, Math.ceil(ts / SECOND) * SECOND);
    return bar && bar.ts - ts <= MAX_LAG_MS ? bar : undefined;
  };
  return marks.list(market).map((mark) => {
    const entry = barAt(mark.ts + ENTRY_DELAY_MS);
    const moves = HORIZONS_MS.map((horizon) => {
      const exit = entry && barAt(entry.ts + horizon);
      return exit ? toBps(entry.open, exit.open, mark.direction) : null;
    });
    return { ...mark, moves };
  });
}
