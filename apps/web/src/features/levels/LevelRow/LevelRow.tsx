import type { LevelRow as Level } from '../../../api';
import { exactPrice, memo, signedUsd, time, tone, usd } from '../../../lib';
import { Reactions } from '../Reactions';
import { VolumeBar } from '../VolumeBar';
import styles from './LevelRow.module.css';

const LETTERS = { pushed: 'P', absorbed: 'A' };

type Props = {
	row: Level;
	step: number;
	/** Volume of the largest level shown, for the length of the bar. */
	maxUsd: number;
	isCurrent: boolean;
	isSelected: boolean;
	onClick: (level: number) => void;
};

export const LevelRow = memo(({ row, step, maxUsd, isCurrent, isSelected, onClick }: Props) => {
	const { largest } = row;
	const delta = row.buyUsd - row.sellUsd;
	return (
		<tr
			class={[styles.row, isCurrent && styles.current, isSelected && styles.selected].filter(Boolean).join(' ')}
			aria-current={isCurrent || undefined}
			tabIndex={0}
			onClick={() => onClick(row.level)}
			onKeyDown={(event) => event.key === 'Enter' && onClick(row.level)}
		>
			<td class={styles.price}>{exactPrice(row.price, step)}</td>
			<td class={styles.volume}>
				<VolumeBar buyUsd={row.buyUsd} sellUsd={row.sellUsd} maxUsd={maxUsd} />
			</td>
			<td class={tone(delta)}>{signedUsd(delta)}</td>
			<td>{row.trades.toLocaleString('en-US')}</td>
			<td>{Math.round(100 * row.recentShare)}%</td>
			<td>{row.visits}</td>
			<td>
				<Reactions held={row.held} broken={row.broken} />
			</td>
			<td class={largest ? tone(largest.side) : ''}>
				{largest ? usd(largest.usd) : '–'}
				{largest?.label && <b> {LETTERS[largest.label]}</b>}
			</td>
			<td>{row.lastVisitTs ? time(row.lastVisitTs, false) : '–'}</td>
		</tr>
	);
});
