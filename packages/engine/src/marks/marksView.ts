import type { Mark, MarkStats, MarksView } from '@tapelog/contracts';
import { MARK_FEES_BPS } from '@tapelog/core';
import type { Storage } from '../storage/index.ts';
import { HORIZONS_MS, listMarks } from './listMarks.ts';

/** A move of exactly the fees can come out larger by rounding. */
const ROUNDING_BPS = 1e-9;

/** Statistics after each horizon over the marks whose result is known. */
const statsOf = (marks: Mark[]): MarkStats[] =>
  HORIZONS_MS.map((_, i) => {
    const results = marks
      .map(({ moves }) => moves[i] ?? null)
      .filter((move) => move !== null)
      .map((move) => move - MARK_FEES_BPS);
    const count = results.length;
    if (!count) return { mean: null, correct: null, count };
    return {
      mean: results.reduce((sum, result) => sum + result, 0) / count,
      correct: results.filter((result) => result > ROUNDING_BPS).length / count,
      count,
    };
  });

/** Marks of a ticker with its statistics and those of every ticker with marks, recorded or not. */
export function marksView(storage: Pick<Storage, 'marks' | 'bars'>, market: number): MarksView {
  const marks = listMarks(storage, market);
  const others = storage.marks.markets().filter((id) => id !== market);
  const all = [marks, ...others.map((id) => listMarks(storage, id))].flat();
  return { marks, own: statsOf(marks), all: statsOf(all) };
}
