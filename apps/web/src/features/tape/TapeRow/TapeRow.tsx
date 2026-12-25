import type { SeriesRow } from '../../../api';
import { tip } from '../../../components';
import { LABEL_LETTERS, bps, exactPrice, memo, time, tone, usd } from '../../../lib';
import { DROP, LARGE_RANK } from '../constants';
import styles from './TapeRow.module.css';

interface Props {
  row: SeriesRow;
  tickSize: number;
  labels: boolean;
  /** The series ended at the chosen level or at the one pointed at. */
  mark: 'chosen' | 'pointed' | null;
}

export const TapeRow = memo(({ row, tickSize, labels, mark }: Props) => (
  <tr class={mark ? styles[mark] : ''}>
    <td>{time(row.knownTs)}</td>
    <td class={tone(row.side)}>{row.side === 1 ? 'Buy' : 'Sell'}</td>
    <td class={(row.sizeRank ?? 0) >= LARGE_RANK ? styles.large : ''}>{usd(row.usd)}</td>
    <td>{exactPrice(row.lastPrice, tickSize)}</td>
    <td class={tone(row.effectBps)}>{bps(row.effectBps, 2)}</td>
    <td data-drop={DROP.efficiency}>
      {row.efficiency === null ? '·' : Math.round(row.efficiency)}
    </td>
    {[row.ret10, row.ret60, row.ret300].map((move, i) => (
      <td key={i} class={tone(move)} data-drop={DROP.retention[i]}>
        {bps(move)}
      </td>
    ))}
    {labels && (
      <td class={styles.labels}>
        {row.label && (
          <span class={styles[row.label]} {...tip(row.label)}>
            <span class={styles.full}>{row.label}</span>
            <span class={styles.short}>{LABEL_LETTERS[row.label]}</span>
          </span>
        )}
        {row.revertedTs && (
          <span class="dim" {...tip(`Lost half of the move at ${time(row.revertedTs)}`)}>
            <span class={styles.full}>reverted</span>
            <span class={styles.short}>rev</span>
          </span>
        )}
      </td>
    )}
  </tr>
));
