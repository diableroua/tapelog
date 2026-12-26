import { memo } from 'react';
import type { SeriesRow } from '../../../api';
import { tip } from '../../../components';
import { LABEL_LETTERS, bps, exactPrice, time, tone, usd } from '../../../lib';
import { DROP, LARGE_RANK, MARK_NAMES } from '../constants';
import styles from './TapeRow.module.css';

const RETENTION = ['ret10', 'ret60', 'ret300'] as const;

interface Props {
  row: SeriesRow;
  tickSize: number;
  labels: boolean;
  /** The series ended at the chosen level or at the one pointed at. */
  mark: 'chosen' | 'pointed' | null;
}

export const TapeRow = memo(({ row, tickSize, labels, mark }: Props) => (
  <tr className={mark ? styles[mark] : ''}>
    <td>
      {time(row.knownTs)}
      {mark && <span className={styles.spoken}>{MARK_NAMES[mark]}</span>}
    </td>
    <td className={tone(row.side)}>{row.side === 1 ? 'Buy' : 'Sell'}</td>
    <td className={(row.sizeRank ?? 0) >= LARGE_RANK ? styles.large : ''}>{usd(row.usd)}</td>
    <td>{exactPrice(row.lastPrice, tickSize)}</td>
    <td className={tone(row.effectBps)}>{bps(row.effectBps, 2)}</td>
    <td data-drop={DROP.efficiency}>
      {row.efficiency === null ? '·' : Math.round(row.efficiency)}
    </td>
    {RETENTION.map((name, i) => (
      <td key={name} className={tone(row[name])} data-drop={DROP.retention[i]}>
        {bps(row[name])}
      </td>
    ))}
    {labels && (
      <td className={styles.labels}>
        {row.label && (
          <span className={styles[row.label]} {...tip(row.label)}>
            <span className={styles.full}>{row.label}</span>
            <span className={styles.short}>{LABEL_LETTERS[row.label]}</span>
          </span>
        )}
        {row.revertedTs && (
          <span className="dim" {...tip(`Lost half of the move at ${time(row.revertedTs)}`)}>
            <span className={styles.full}>reverted</span>
            <span className={styles.short}>rev</span>
          </span>
        )}
      </td>
    )}
  </tr>
));
