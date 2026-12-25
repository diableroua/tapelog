import { useLayoutEffect, useMemo, useRef } from 'react';
import type { LevelsView } from '../../api';
import { alignedRows, inRange, reuseRows, sameNumbers } from './helpers';

const volumeOf = (row: { buyUsd: number; sellUsd: number } | undefined) =>
  row ? row.buyUsd + row.sellUsd : 0;

/** `next` with what `keep` finds equal in the last draw taken from there, so that it keeps its identity. */
function useKept<T>(next: T, keep: (drawn: T, next: T) => T): T {
  const drawn = useRef(next);
  const kept = useMemo(
    // eslint-disable-next-line react-hooks/refs -- the values never depend on it, only which of two equal objects is taken
    () => (drawn.current === next ? next : keep(drawn.current, next)),
    [keep, next],
  );
  useLayoutEffect(() => {
    drawn.current = kept;
  });
  return kept;
}

/**
 * Rows of the grid and the largest volumes their bars are measured by. Rows and maxima that did not change since the
 * last poll keep their identity, so that only the lines that changed are drawn again.
 * `all` holds every level of the period, `rows` those from `low` to `high`, all without these bounds.
 */
export function useGridRows(
  view: LevelsView | undefined,
  columns: (number | null)[],
  step: number,
  low: number | null,
  high: number | null,
) {
  // By value: the screen makes a new list of columns at every draw.
  const key = JSON.stringify(columns);
  const aligned = useMemo(
    () => (view ? alignedRows(view, JSON.parse(key) as (number | null)[], step) : []),
    [view, key, step],
  );
  const all = useKept(aligned, reuseRows);
  const rows = useMemo(
    () => inRange(all, low === null || high === null ? null : { low, high }),
    [all, low, high],
  );
  const maxima = useKept(
    columns.map((_, i) => Math.max(...rows.map((row) => volumeOf(row.cells[i])))),
    sameNumbers,
  );
  const summaryMax = Math.max(...rows.map((row) => volumeOf(row.summary)));
  return { all, rows, maxima, summaryMax };
}
