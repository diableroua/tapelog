import type { Market } from '../../../api';
import type { Period } from '../../../lib';
import { StatusLine } from '../StatusLine';
import { Ticker } from '../Ticker';
import styles from './StatusPanel.module.css';

/** Price, connection, loading and missing data of every market shown. */
export function StatusPanel({ markets, period }: { markets: Market[]; period: Period }) {
  if (!markets.length)
    return <p class={`${styles.empty} dim`}>No ticker of this coin is recorded</p>;
  return (
    <div class={styles.list}>
      {markets.map((market) => (
        <div key={market.id} class={styles.market}>
          <Ticker market={market} />
          <StatusLine market={market.id} period={period} />
        </div>
      ))}
    </div>
  );
}
