import { statusOf, type Market } from '../../../api';
import { tip } from '../../../components';
import { useLive } from '../../../hooks';
import { exactPrice, unitNote } from '../../../lib';
import styles from './Ticker.module.css';

/** What the numbers on the screen belong to. */
export function Ticker({ market }: { market: Market }) {
  const price = useLive((live) => statusOf(live, market.id)?.price ?? null);
  const unit = unitNote(market.scale);
  return (
    <div className={styles.ticker}>
      <strong>{price === null ? '–' : exactPrice(price, market.tickSize)}</strong>
      <small>
        {market.symbol}, {market.exchange}
      </small>
      {unit && <small {...tip(unit.hint)}>{unit.text}</small>}
    </div>
  );
}
