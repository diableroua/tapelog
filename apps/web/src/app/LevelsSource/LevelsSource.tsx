import { useLayoutEffect } from 'react';
import type { LevelsView } from '../../api';
import type { Store } from '../../hooks';
import { useLevelsView, type LevelQuery } from '../../features/levels';

/** The last levels answer, or the error of the last request with the rows of an earlier one. */
export interface LevelsState {
  data: LevelsView | undefined;
  error: string | undefined;
}

interface Props {
  /** Market with levels of each column, null for a column without the shared step. */
  levelMarkets: (number | null)[];
  query: LevelQuery | undefined;
  levels: Store<LevelsState>;
}

/**
 * Polls the levels for the levels window and the tapes, whether that window is open or not, and draws nothing:
 * a new answer redraws only what reads it.
 */
export function LevelsSource({ levelMarkets, query, levels }: Props) {
  const { data, error } = useLevelsView(
    levelMarkets.filter((id) => id !== null),
    query,
  );
  // Before the screen is drawn: old levels never appear at the prices of a new step.
  useLayoutEffect(() => levels.set({ data, error }), [levels, data, error]);
  useLayoutEffect(() => () => levels.set({ data: undefined, error: undefined }), [levels]);
  return null;
}
