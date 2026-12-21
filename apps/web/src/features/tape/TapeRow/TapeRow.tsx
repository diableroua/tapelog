import type { SeriesRow } from '../../../api';
import { bps, exactPrice, memo, time, tone, usd } from '../../../lib';
import { LARGE_RANK } from '../constants';
import styles from './TapeRow.module.css';

type Props = { row: SeriesRow; tickSize: number; labels: boolean; isHighlighted: boolean };

export const TapeRow = memo(({ row, tickSize, labels, isHighlighted }: Props) => (
	<tr
		class={[(row.sizeRank ?? 0) >= LARGE_RANK && styles.large, isHighlighted && styles.highlighted]
			.filter(Boolean)
			.join(' ')}
	>
		<td>{time(row.knownTs)}</td>
		<td class={tone(row.side)}>{row.side === 1 ? 'Buy' : 'Sell'}</td>
		<td class={styles.size}>{usd(row.usd)}</td>
		<td>{exactPrice(row.lastPrice, tickSize)}</td>
		<td class={tone(row.effectBps)}>{bps(row.effectBps, 2)}</td>
		<td>{row.efficiency === null ? '·' : Math.round(row.efficiency)}</td>
		{[row.ret10, row.ret60, row.ret300].map((move, i) => (
			<td key={i} class={tone(move)}>
				{bps(move)}
			</td>
		))}
		{labels && (
			<td class={styles.labels}>
				{row.label && <span class={styles[row.label]}>{row.label}</span>}
				{row.revertedTs && (
					<span class="dim" title={`Lost half of the move at ${time(row.revertedTs)}`}>
						reverted
					</span>
				)}
			</td>
		)}
	</tr>
));
