import type { Market } from '../../../api';
import { useLive } from '../../../hooks';
import { exactPrice } from '../../../lib';
import styles from './Ticker.module.css';

export function Ticker({ market }: { market: Market }) {
	const price = useLive(({ status }) => status[market.id]?.price ?? null);
	return (
		<div class={styles.ticker}>
			<strong>{price === null ? '–' : exactPrice(price)}</strong>
			<small>{market.exchange}</small>
		</div>
	);
}
