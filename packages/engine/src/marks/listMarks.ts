import type { Mark } from '@tapelog/contracts';
import { MINUTE, SECOND, toBps } from '@tapelog/core';
import type { Storage } from '../storage/index.ts';

const ENTRY_DELAY_MS = SECOND;
/** Order of Mark.moves. */
export const HORIZONS_MS = [5, 15, 60].map((min) => min * MINUTE);
/** No price this close to the needed time means a data gap. */
const MAX_LAG_MS = 10 * SECOND;

/** The result of following a mark: enter 1 s later, exit at the first price after the horizon. */
export function movesOf(
  bars: Storage['bars'],
  { market, ts, direction }: Omit<Mark, 'moves'>,
): Mark['moves'] {
  const barAt = (neededTs: number) => {
    const bar = bars.next(market, Math.ceil(neededTs / SECOND) * SECOND);
    return bar && bar.ts - neededTs <= MAX_LAG_MS ? bar : undefined;
  };
  const entry = barAt(ts + ENTRY_DELAY_MS);
  return HORIZONS_MS.map((horizon) => {
    const exit = entry && barAt(entry.ts + horizon);
    return exit ? toBps(entry.open, exit.open, direction) : null;
  });
}

/** Marks with their results: the kept ones as they are, the others from the prices stored now. */
export function listMarks(
  { marks, bars }: Pick<Storage, 'marks' | 'bars'>,
  market: number,
): Mark[] {
  return marks.list(market).map((mark) => ({ ...mark, moves: mark.moves ?? movesOf(bars, mark) }));
}
