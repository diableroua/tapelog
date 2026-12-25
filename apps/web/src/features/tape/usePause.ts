import { useState } from 'preact/hooks';
import type { SeriesRow } from '../../api';
import { pausedView } from './helpers';

/** Holds the set of rows still while paused. Values of the held rows keep updating. */
export function usePause(rows: SeriesRow[]) {
  const [held, setHeld] = useState<SeriesRow[] | null>(null);
  const actions = { pause: () => rows.length > 0 && setHeld(rows), resume: () => setHeld(null) };
  return { ...pausedView(rows, held), ...actions };
}
