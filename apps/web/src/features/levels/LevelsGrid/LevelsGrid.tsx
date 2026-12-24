import { levelOf } from '@tapelog/core';
import { useMemo } from 'preact/hooks';
import { statusOf, type LevelsView, type LiveState } from '../../../api';
import { useLive } from '../../../hooks';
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

type Props = {
	view: LevelsView | undefined;
	/** The last request failed: the rows shown are from an earlier one. */
	error: string | undefined;
	/** Market of each column of the screen, null for a column without levels. */
	columns: (number | null)[];
	/** Exchange of each column. */
	exchanges: string[];
	reference: number;
	step: number;
	rangePct: number;
	/** Only to scroll to the price once for each period. */
	period: Period;
	labels: boolean;
	/** Reference level of the chosen level. */
	selected: number | null;
	onHover: (level: number | null) => void;
	/** null forgets the chosen level. */
	onSelect: (choice: LevelChoice | null) => void;
};

/** Levels of every column on the reference scale with their summary: one grid, one scroll. */
export function LevelsGrid(props: Props) {
	const { view, error, columns, exchanges, reference, step, rangePct, labels, selected } = props;
	// Only numbers that change when the price enters another level, so that a price tick does not redraw the grid.
	const priceOf = (live: LiveState) => statusOf(live, reference)?.price ?? null;
	const current = useLive((live) => {
		const price = priceOf(live);
		return price === null ? null : levelOf(price, step);
	});
	const low = useLive((live) => levelRange(priceOf(live), step, rangePct)?.low ?? null);
	const high = useLive((live) => levelRange(priceOf(live), step, rangePct)?.high ?? null);
	const range = low === null || high === null ? null : { low, high };
	const { all, rows, maxima, summaryMax } = useGridRows(view, columns, step, range);

	const coverage = view ? coverageOf(view.columns, columns, exchanges) : NO_COVERAGE;
	const names = useMemo(() => new Map(coverage.confirming), [JSON.stringify(coverage.confirming)]);
	const referenceIndex = columns.indexOf(reference);
	const fields = columns.length === 1 ? ALL_FIELDS : COMPACT_FIELDS;

	const { grid, goToPrice } = useScrollToPrice(
		JSON.stringify([columns, step, rangePct, props.period]),
		rows.some((row) => row.level === current),
	);
	const { active, move, focusIn } = useGridFocus(rows, columns.length, current);
	const highlight = useHighlight(props.onHover);
	/** An empty cell opens nothing. A summary cell opens the level of the reference market. */
	const choose = (cell: GridCell | null) => {
		if (!cell) return;
		const index = cell.column === SUMMARY_COLUMN ? referenceIndex : cell.column;
		const hasData = rows.find((row) => row.level === cell.level)?.cells[index] !== undefined;
		const market = columns[index];
		if (!hasData || market === null || market === undefined) return;
		const shift = shiftOf(view?.columns.find((column) => column.market === market));
		props.onSelect({ market, level: cell.level + shift, aligned: cell.level });
	};

	const onKeyDown = (event: KeyboardEvent) => {
		if (event.key === 'Enter') choose(cellOf(event.target));
		else if (event.key === 'Escape') props.onSelect(null);
		else move(event);
	};

	const note = !view
		? !error && 'Loading…'
		: !all.length
			? 'No data for this period yet'
			: !rows.length && `No trades within ±${rangePct}% of the price`;
	return (
		<div
			ref={grid}
			role="grid"
			aria-label="Levels"
			class={[styles.grid, columns.length === 1 && styles.full, error && view && styles.stale]
				.filter(Boolean)
				.join(' ')}
			onPointerOver={(event) => highlight.point(cellOf(event.target)?.level ?? null)}
			onPointerLeave={() => highlight.point(null)}
			onFocusIn={(event) => {
				const cell = cellOf(event.target);
				if (cell) focusIn(cell);
				// A click leaves the focus behind it: only the focus moved with the keys points at a level.
				highlight.focus((event.target as Element).matches(':focus-visible') ? (cell?.level ?? null) : null);
			}}
			onFocusOut={(event) => !grid.current?.contains(event.relatedTarget as Node) && highlight.focus(null)}
			onClick={(event) => choose(cellOf(event.target))}
			onKeyDown={onKeyDown}
		>
			<div role="row" class={styles.headRow}>
				<SummaryHead incomplete={coverage.incomplete} error={error} onGoToPrice={goToPrice} />
				{columns.map((market, i) => (
					<GroupHead
						key={i}
						market={market}
						column={view?.columns.find((column) => column.market === market)}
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
					focusColumn={row.level === active?.level ? active.column : null}
				/>
			))}
			{note && <p class={`${styles.note} dim`}>{note}</p>}
		</div>
	);
}
