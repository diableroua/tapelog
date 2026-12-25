import { memo } from 'react';
import type { Field } from '../constants';
import { LevelFields } from '../LevelFields';
import { SummaryCell } from '../SummaryCell';
import type { GridRow } from '../types';
import { SUMMARY_COLUMN } from '../useGridFocus';
import styles from './GridLine.module.css';

interface Props {
  row: GridRow;
  step: number;
  fields: Field[];
  /** Volume of the largest level of each column. */
  maxima: number[];
  summaryMax: number;
  /** Exchange of each market that can confirm: aligned and complete. */
  names: Map<number, string>;
  /** Some aligned column is incomplete, so the summary lacks part of the volume. */
  isPartial: boolean;
  /** Column of the reference market: a summary cell opens its level. */
  referenceIndex: number;
  labels: boolean;
  isCurrent: boolean;
  isSelected: boolean;
  /** Column of the cell that takes the tab stop of the grid, null when it is on another line. */
  focusColumn: number | null;
}

/** One level across the summary and every column. Pointer, keys and clicks are handled by the grid. */
export const GridLine = memo((props: Props) => {
  const {
    row,
    step,
    fields,
    maxima,
    summaryMax,
    names,
    isPartial,
    referenceIndex,
    labels,
    isCurrent,
    isSelected,
    focusColumn,
  } = props;
  const cellClass = (column: number, kind: string | undefined) => {
    const isEmpty = !row.cells[column === SUMMARY_COLUMN ? referenceIndex : column];
    return [styles.cell, kind, isEmpty && styles.empty].filter(Boolean).join(' ');
  };
  return (
    <div
      role="row"
      className={`${styles.line} ${isSelected ? styles.selected : ''}`}
      aria-selected={isSelected}
      data-level={row.level}
    >
      <div
        role="gridcell"
        className={cellClass(SUMMARY_COLUMN, styles.summary)}
        data-column={SUMMARY_COLUMN}
        tabIndex={focusColumn === SUMMARY_COLUMN ? 0 : -1}
        aria-current={isCurrent || undefined}
      >
        <SummaryCell
          price={row.price}
          step={step}
          summary={row.summary}
          maxUsd={summaryMax}
          names={names}
          isPartial={isPartial}
          isCurrent={isCurrent}
        />
      </div>
      {row.cells.map((cell, i) => (
        <div
          // eslint-disable-next-line react/no-array-index-key -- a cell is its place: column i of the grid
          key={i}
          role="gridcell"
          className={cellClass(i, styles.group)}
          data-column={i}
          tabIndex={focusColumn === i ? 0 : -1}
        >
          {cell && <LevelFields row={cell} fields={fields} maxUsd={maxima[i]!} labels={labels} />}
        </div>
      ))}
    </div>
  );
});
