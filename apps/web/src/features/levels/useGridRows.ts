import { useMemo, useRef } from 'preact/hooks';
import type { LevelsView } from '../../api';
import { alignedRows, inRange, reuseRows, sameNumbers } from './helpers';
import type { GridRow } from './types';

type Range = { low: number; high: number } | null;

const volumeOf = (row: { buyUsd: number; sellUsd: number } | undefined) =>
  row ? row.buyUsd + row.sellUsd : 0;

/**
 * Rows of the grid and the largest volumes their bars are measured by. Rows and maxima that did not change since the
 * last poll keep their identity, so that only the lines that changed are drawn again.
 * `all` holds every level of the period, `rows` those in the range.
 */
export function useGridRows(
  view: LevelsView | undefined,
  columns: (number | null)[],
  step: number,
  range: Range,
) {
  const previous = useRef<GridRow[]>([]);
  const all = useMemo(() => {
    const next = view ? alignedRows(view, columns, step) : [];
    previous.current = reuseRows(previous.current, next);
    return previous.current;
  }, [view, columns.join(), step]);
  const rows = useMemo(() => inRange(all, range), [all, range?.low, range?.high]);

  const maxima = useRef<number[]>([]);
  maxima.current = sameNumbers(
    maxima.current,
    columns.map((_, i) => Math.max(...rows.map((row) => volumeOf(row.cells[i])))),
  );
  const summaryMax = Math.max(...rows.map((row) => volumeOf(row.summary)));
  return { all, rows, maxima: maxima.current, summaryMax };
}
