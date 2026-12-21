import { memo } from '../../../lib';
import type { Field } from '../constants';
import { LevelFields } from '../LevelFields';
import { SummaryCell } from '../SummaryCell';
import type { GridRow } from '../types';
import styles from './GridLine.module.css';

type Props = {
	row: GridRow;
	step: number;
	fields: Field[];
	/** Volume of the largest level of each column. */
	maxima: number[];
	summaryMax: number;
	names: Map<number, string>;
	labels: boolean;
	isCurrent: boolean;
	isSelected: boolean;
};

/** One level across the summary and every column. Pointer and clicks are handled by the grid. */
export const GridLine = memo(
	({ row, step, fields, maxima, summaryMax, names, labels, isCurrent, isSelected }: Props) => (
		<div
			class={[styles.line, isCurrent && styles.current, isSelected && styles.selected].filter(Boolean).join(' ')}
			data-level={row.level}
			aria-current={isCurrent || undefined}
		>
			<div class={`${styles.cell} ${styles.summary}`} tabIndex={0}>
				<SummaryCell price={row.price} step={step} summary={row.summary} maxUsd={summaryMax} names={names} />
			</div>
			{row.cells.map((cell, i) => (
				<div key={i} class={`${styles.cell} ${styles.group}`} data-column={i} tabIndex={cell ? 0 : undefined}>
					{cell && <LevelFields row={cell} fields={fields} maxUsd={maxima[i]!} labels={labels} />}
				</div>
			))}
		</div>
	),
);
