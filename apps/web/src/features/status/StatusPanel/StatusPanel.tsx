import type { Market } from '../../../api';
import type { Period } from '../../../lib';
import { StatusLine } from '../StatusLine';
import { Ticker } from '../Ticker';
import styles from './StatusPanel.module.css';

interface Props {
  markets: Market[];
  period: Period;
  /** Said when there is no market. */
  empty: string;
}

/** Price, connection, loading and missing data of every market shown. */
export function StatusPanel({ markets, period, empty }: Props) {
  if (!markets.length) return <p className={`${styles.empty} dim`}>{empty}</p>;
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
