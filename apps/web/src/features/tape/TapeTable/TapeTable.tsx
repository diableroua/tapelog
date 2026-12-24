import type { SeriesRow } from '../../../api';
import { Panel } from '../../../components';
import { DROP } from '../constants';
import { isAtLevel, rowKey } from '../helpers';
import { TapeRow } from '../TapeRow';
import { usePause } from '../usePause';
import styles from './TapeTable.module.css';

const RETENTION_HINT = 'Move from the price before the series, bps in its direction';

type Props = {
	/** undefined while loading. */
	rows: SeriesRow[] | undefined;
	error: string | undefined;
	tickSize: number;
	labels: boolean;
	highlight: { level: number; step: number; shift: number } | null;
};

/** Stands still while the pointer is over it. */
export function TapeTable({ rows: loaded, error, tickSize, labels, highlight }: Props) {
	const { rows, isPaused, waiting, pause, resume } = usePause(loaded ?? []);
	return (
		<Panel
			title={
				<>
					Tape <small>series of market orders, top 10% by size</small>
					{isPaused && <span class={`${styles.paused} warn`}>Paused{waiting > 0 && `, ${waiting} new`}</span>}
				</>
			}
			empty={!rows.length && !error && (loaded ? 'No series of this size yet' : 'Loading…')}
			error={error}
			scrollProps={{ onPointerEnter: pause, onPointerLeave: resume }}
		>
			<div class={styles.tape}>
				<table class={styles.table}>
					<thead>
						<tr>
							<th>Time</th>
							<th>Side</th>
							<th>USD</th>
							<th>Price</th>
							<th title="Move made by the series, bps in its direction">Effect</th>
							<th
								title="Percentile of the effect among series of similar size over 24 h"
								data-drop={DROP.efficiency}
							>
								Eff.
							</th>
							<th title={RETENTION_HINT} data-drop={DROP.retention[0]}>
								10s
							</th>
							<th title={RETENTION_HINT} data-drop={DROP.retention[1]}>
								1m
							</th>
							<th title={RETENTION_HINT}>5m</th>
							{labels && <th class={styles.label}>Label</th>}
						</tr>
					</thead>
					<tbody>
						{rows.map((row) => (
							<TapeRow
								key={rowKey(row)}
								row={row}
								tickSize={tickSize}
								labels={labels}
								isHighlighted={
									highlight !== null &&
									isAtLevel(row.lastPrice, highlight.step, highlight.shift, highlight.level)
								}
							/>
						))}
					</tbody>
				</table>
			</div>
		</Panel>
	);
}
