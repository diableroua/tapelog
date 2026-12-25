import type { Market } from '../../../api';
import type { Period } from '../../../lib';
import { StatusLine } from '../StatusLine';
import { Ticker } from '../Ticker';
import styles from './StatusPanel.module.css';

interface Props {
  markets: Market[];
  period: Period;
  /** False until a coin is chosen or recorded. */
  hasCoin: boolean;
}

/** Price, connection, loading and missing data of every market shown. */
export function StatusPanel({ markets, period, hasCoin }: Props) {
  if (!markets.length)
    return (
      <p className={`${styles.empty} dim`}>
        {hasCoin ? 'No ticker of this coin is recorded' : 'No coin chosen'}
      </p>
    );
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
