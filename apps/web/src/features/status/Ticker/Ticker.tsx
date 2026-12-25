import { statusOf, type Market } from '../../../api';
import { useLive } from '../../../hooks';
import { TYPE_NAMES, exactPrice } from '../../../lib';
import styles from './Ticker.module.css';

/** What the numbers on the screen belong to. */
export function Ticker({ market }: { market: Market }) {
  const price = useLive((live) => statusOf(live, market.id)?.price ?? null);
  return (
    <div className={styles.ticker}>
      <strong>{price === null ? '–' : exactPrice(price, market.tickSize)}</strong>
      <small>
        {market.symbol}, {market.exchange} {TYPE_NAMES[market.type]}
      </small>
    </div>
  );
}
