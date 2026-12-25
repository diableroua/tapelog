import type { Market } from '../../../api';
import type { Period } from '../../../lib';
import { StatusLine } from '../StatusLine';
import { Ticker } from '../Ticker';
import styles from './StatusPanel.module.css';

/** Price, connection, loading and missing data of every market shown. */
export function StatusPanel({ markets, period }: { markets: Market[]; period: Period }) {
  if (!markets.length)
    return <p className={`${styles.empty} dim`}>No ticker of this coin is recorded</p>;
  return (
    <div className={styles.list}>
      {markets.map((market) => (
        <div key={market.id} className={styles.market}>
          <Ticker market={market} />
          <StatusLine market={market.id} period={period} />
        </div>
      ))}
    </div>
  );
}
