import { levelOf } from '@tapelog/core';
import { useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import { statusOf, type LevelsView } from '../../../api';
import { useLive } from '../../../hooks';
import { ALL_FIELDS, COMPACT_FIELDS, FIELDS } from '../constants';
import { GridLine } from '../GridLine';
import { alignedRows, inRange, shiftOf } from '../helpers';
import type { LevelChoice } from '../types';
import styles from './LevelsGrid.module.css';

type Props = {
	view: LevelsView | undefined;
	error: string | undefined;
	/** Market of each column of the screen, null for a column without levels. */
	columns: (number | null)[];
	/** Exchange of each column. */
	exchanges: string[];
	reference: number | undefined;
	step: number;
	rangePct: number;
	labels: boolean;
	/** Reference level of the chosen level. */
	selected: number | null;
	onHover: (level: number | null) => void;
	onSelect: (choice: LevelChoice) => void;
};

const volumeOf = (row: { buyUsd: number; sellUsd: number } | undefined) => (row ? row.buyUsd + row.sellUsd : 0);

/** Levels of every column on the reference scale with their summary: one grid, one scroll. */
export function LevelsGrid(props: Props) {
	const { view, error, columns, exchanges, reference, step, rangePct, labels, selected } = props;
	const price = useLive((live) => (reference === undefined ? null : (statusOf(live, reference)?.price ?? null)));
	const all = useMemo(() => (view ? alignedRows(view, columns, step) : []), [view, columns.join(), step]);
	const rows = useMemo(() => inRange(all, step, price, rangePct), [all, price, rangePct]);
	const maxima = useMemo(() => columns.map((_, i) => Math.max(...rows.map((row) => volumeOf(row.cells[i])))), [rows]);
	const summaryMax = useMemo(() => Math.max(...rows.map((row) => volumeOf(row.summary))), [rows]);
	const names = useMemo(() => {
		const aligned = view?.columns.filter((column) => column.shift !== null) ?? [];
		return new Map(aligned.map(({ market }) => [market, exchanges[columns.indexOf(market)] ?? '']));
	}, [view, exchanges.join()]);
	const fields = columns.length === 1 ? ALL_FIELDS : COMPACT_FIELDS;
	const current = price === null ? null : levelOf(price, step);

	const scroll = useRef<HTMLDivElement>(null);
	const goToPrice = () => {
		const cell = scroll.current?.querySelector<HTMLElement>('[aria-current] > *');
		if (cell && scroll.current) scroll.current.scrollTop = cell.offsetTop - scroll.current.clientHeight / 2;
	};
	// The price arrives with the live stream, the rows with the poll: scroll when both are there.
	const hasCurrent = rows.some((row) => row.level === current);
	useLayoutEffect(goToPrice, [columns.join(), step, rangePct, hasCurrent]);

	const hovered = useRef<number | null>(null);
	const hover = (level: number | null) => {
		if (level !== hovered.current) props.onHover((hovered.current = level));
	};
	const levelAt = (target: EventTarget | null) => {
		const level = (target as Element).closest<HTMLElement>('[data-level]')?.dataset.level;
		return level === undefined ? null : Number(level);
	};
	/** A summary cell opens the level of the reference market. */
	const choose = (target: EventTarget | null) => {
		const level = levelAt(target);
		const index = (target as Element).closest<HTMLElement>('[data-column]')?.dataset.column;
		const market = index === undefined ? reference : columns[Number(index)];
		if (level === null || market === undefined || market === null) return;
		const shift = shiftOf(view?.columns.find((column) => column.market === market));
		props.onSelect({ market, level: level + shift, aligned: level });
	};

	const note =
		error ??
		(!view
			? 'Loading…'
			: !all.length
				? 'No data for this period yet'
				: !rows.length && `No trades within ±${rangePct}% of the price`);
	return (
		<div
			ref={scroll}
			class={`${styles.grid} ${columns.length === 1 ? styles.full : ''}`}
			onPointerOver={(event) => hover(levelAt(event.target))}
			onPointerLeave={() => hover(null)}
			onClick={(event) => choose(event.target)}
			onKeyDown={(event) => event.key === 'Enter' && choose(event.target)}
		>
			<div class={`${styles.head} ${styles.summary}`}>
				<button class={styles.goToPrice} onClick={goToPrice}>
					Go to price
				</button>
				<span>Price</span>
				<span>Volume</span>
				<span title="Exchanges with a large volume at the level (80th percentile of their own levels) out of the aligned ones">
					Conf.
				</span>
			</div>
			{columns.map((_, i) => (
				<div key={i} class={`${styles.head} ${styles.group} ${i === columns.length - 1 ? styles.last : ''}`}>
					{fields.map((field) => (
						<span key={field} title={FIELDS[field].title || undefined}>
							{FIELDS[field].name}
						</span>
					))}
				</div>
			))}
			{rows.map((row) => (
				<GridLine
					key={row.level}
					row={row}
					step={step}
					fields={fields}
					maxima={maxima}
					summaryMax={summaryMax}
					names={names}
					labels={labels}
					isCurrent={row.level === current}
					isSelected={row.level === selected}
				/>
			))}
			{note && <p class={`${styles.note} ${error ? 'error' : 'dim'}`}>{note}</p>}
		</div>
	);
}
