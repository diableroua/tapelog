import { tip } from '../../../components';
import { summaryVolume } from '../helpers';
import styles from './VolumeBar.module.css';

/** The longest bar leaves room for its number. */
const MAX_WIDTH_PCT = 60;
const PARTIAL_HINT =
  'Partial sum: some exchanges have gaps of over 5 min in total in this period, so the volume is at least this';

/** `isPartial`: the volume lacks the trades of some gaps, so it is a lower bound. */
interface Props {
  buyUsd: number;
  sellUsd: number;
  maxUsd: number;
  isPartial?: boolean;
}

export function VolumeBar({ buyUsd, sellUsd, maxUsd, isPartial = false }: Props) {
  const total = buyUsd + sellUsd;
  return (
    <div className={styles.volume} {...tip(isPartial ? PARTIAL_HINT : undefined)}>
      <div
        className={`${styles.bar} ${isPartial ? styles.partial : ''}`}
        style={{ width: `${(MAX_WIDTH_PCT * total) / maxUsd}%` }}
      >
        <div className={styles.buys} style={{ width: `${(100 * buyUsd) / total}%` }} />
      </div>
      {summaryVolume(total, isPartial)}
    </div>
  );
}
