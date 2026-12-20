import { usd } from '../../../lib';
import styles from './VolumeBar.module.css';

/** The longest bar leaves room for its number. */
const MAX_WIDTH_PCT = 60;

type Props = { buyUsd: number; sellUsd: number; maxUsd: number };

export function VolumeBar({ buyUsd, sellUsd, maxUsd }: Props) {
	const total = buyUsd + sellUsd;
	return (
		<div class={styles.volume}>
			<div class={styles.bar} style={{ width: `${(MAX_WIDTH_PCT * total) / maxUsd}%` }}>
				<div class={styles.buys} style={{ width: `${(100 * buyUsd) / total}%` }} />
			</div>
			{usd(total)}
		</div>
	);
}
