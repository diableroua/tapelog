import { levelOf } from '@tapelog/core';
import { useLayoutEffect, useMemo, useRef } from 'react';
import { statusOf, type LevelsView, type LiveState } from '../../../api';
import { useHover, useLive } from '../../../hooks';
import type { Period } from '../../../lib';
import { ALL_FIELDS, COMPACT_FIELDS } from '../constants';
import { GridLine } from '../GridLine';
import { GroupHead } from '../GroupHead';
import { coverageOf, levelRange, shiftOf } from '../helpers';
import { SummaryHead } from '../SummaryHead';
import type { LevelChoice } from '../types';
import { cellOf, SUMMARY_COLUMN, useGridFocus, type GridCell } from '../useGridFocus';
import { useGridRows } from '../useGridRows';
import { useHighlight } from '../useHighlight';
import { useScrollToPrice } from '../useScrollToPrice';
import styles from './LevelsGrid.module.css';

const NO_COVERAGE = { confirming: [], incomplete: [] };

interface Props {
  view: LevelsView | undefined;
  /** The last request failed: the rows shown are from an earlier one. */
  error: string | undefined;
  /** Market of each column of the screen, null for a column without levels. */
  columns: (number | null)[];
  /** Exchange of each column. */
  exchanges: string[];
  reference: number;
  period: Period;
  step: number;
  rangePct: number;
  /** Keep the line of the price in view. */
  followPrice: boolean;
  onFollowPrice: (followPrice: boolean) => void;
  labels: boolean;
  /** Reference level of the chosen level. */
  selected: number | null;
  onHover: (level: number | null) => void;
  onSelect: (choice: LevelChoice) => void;
}

/** Levels of every column on the reference scale with their summary: one grid, one scroll. */
export function LevelsGrid(props: Props) {
  const {
    view,
    error,
    columns,
    exchanges,
    reference,
    period,
    step,
    rangePct,
    followPrice,
    onFollowPrice,
    labels,
    selected,
    onHover,
    onSelect,
  } = props;
  // Only numbers that change when the price enters another level, so that a price tick does not redraw the grid.
  const priceOf = (live: LiveState) => statusOf(live, reference)?.price ?? null;
  const current = useLive((live) => {
    const price = priceOf(live);
    return price === null ? null : levelOf(price, step);
  });
  const low = useLive((live) => levelRange(priceOf(live), step, rangePct)?.low ?? null);
  const high = useLive((live) => levelRange(priceOf(live), step, rangePct)?.high ?? null);
  const { all, rows, maxima, summaryMax } = useGridRows(view, columns, step, low, high);

  const coverage = view ? coverageOf(view.columns, columns, exchanges) : NO_COVERAGE;
  // By value: a poll gives a new list even when nothing changed, and every line gets the names.
  const confirming = JSON.stringify(coverage.confirming);
  const names = useMemo(() => new Map(JSON.parse(confirming) as [number, string][]), [confirming]);
  const referenceIndex = columns.indexOf(reference);
  const fields = columns.length === 1 ? ALL_FIELDS : COMPACT_FIELDS;

  const grid = useRef<HTMLDivElement>(null);
  const focus = useGridFocus(grid, rows, columns.length, current);
  const { goToPrice, userActed, pointAt, touch } = useScrollToPrice(grid, {
    rangePct,
    isLoaded: view !== undefined,
    rows,
    current,
    isFollowing: followPrice,
    isByKeys: focus.byKeys !== null,
  });
  const { point, focus: highlightFocus } = useHighlight(onHover);
  useLayoutEffect(() => highlightFocus(focus.byKeys), [highlightFocus, focus.byKeys]);
  useHover(grid, {
    onLeave: () => {
      point(null);
      pointAt(null);
    },
  });
  /** An empty cell opens nothing. A summary cell opens the level of the reference market. */
  const choose = (cell: GridCell | null) => {
    if (!cell) return;
    const index = cell.column === SUMMARY_COLUMN ? referenceIndex : cell.column;
    const hasData = rows.find((row) => row.level === cell.level)?.cells[index] !== undefined;
    const market = columns[index];
    if (!hasData || market === null || market === undefined) return;
    const shift = shiftOf(view?.columns.find((column) => column.market === market));
    onSelect({ market, level: cell.level + shift, aligned: cell.level, reference, step });
  };

  let note: string | false = false;
  if (!view) note = !error && 'Loading…';
  else if (!all.length) note = 'No data for this period yet';
  else if (!rows.length) note = `No trades within ±${rangePct}% of the price`;
  return (
    // eslint-disable-next-line jsx-a11y/interactive-supports-focus -- its cells take the focus, one of them the tab stop
    <div
      ref={grid}
      role="grid"
      aria-label="Levels"
      className={[
        styles.grid,
        columns.length === 1 && styles.full,
        error && view && styles.stale,
        focus.byKeys !== null && styles.byKeys,
      ]
        .filter(Boolean)
        .join(' ')}
      onPointerOver={(event) => {
        point(cellOf(event.target)?.level ?? null);
        pointAt(event.target);
      }}
      onTouchStart={touch}
      onWheel={userActed}
      onPointerDown={() => {
        userActed();
        focus.pointerDown();
      }}
      onFocus={focus.focusIn}
      onBlur={focus.focusOut}
      onClick={(event) => choose(cellOf(event.target))}
      onKeyDown={(event) => {
        userActed();
        if (event.key === 'Enter') choose(cellOf(event.target));
        else focus.move(event);
      }}
    >
      <div role="row" className={styles.headRow}>
        <SummaryHead
          incomplete={coverage.incomplete}
          error={error}
          onGoToPrice={goToPrice}
          followPrice={followPrice}
          onFollowPrice={onFollowPrice}
        />
        {columns.map((market, i) => (
          <GroupHead
            key={exchanges[i]}
            market={market}
            column={view?.columns.find((column) => column.market === market)}
            period={period}
            fields={fields}
            isLast={i === columns.length - 1}
          />
        ))}
      </div>
      {rows.map((row) => (
        <GridLine
          key={row.level}
          row={row}
          step={step}
          fields={fields}
          maxima={maxima}
          summaryMax={summaryMax}
          names={names}
          isPartial={coverage.incomplete.length > 0}
          referenceIndex={referenceIndex}
          labels={labels}
          isCurrent={row.level === current}
          isSelected={row.level === selected}
          focusColumn={row.level === focus.active?.level ? focus.active.column : null}
        />
      ))}
      {note && <p className={`${styles.note} dim`}>{note}</p>}
    </div>
  );
}
