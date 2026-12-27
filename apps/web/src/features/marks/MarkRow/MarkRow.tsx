import type { Mark } from '../../../api';
import { tip } from '../../../components';
import { bps, exactPrice, time, tone } from '../../../lib';
import { HORIZONS } from '../constants';
import styles from './MarkRow.module.css';

const UNKNOWN_HINT = 'Not known yet, or no trade within 10 s of the needed time';

interface Props {
  mark: Mark;
  tickSize: number;
  onRemove: (id: number) => void;
}

export function MarkRow({ mark, tickSize, onRemove }: Props) {
  return (
    <tr>
      <td>{time(mark.ts)}</td>
      <td className={tone(mark.direction)}>{mark.direction === 1 ? 'up' : 'down'}</td>
      <td>{exactPrice(mark.price, tickSize)}</td>
      {mark.moves.map((move, i) => (
        <td
          key={HORIZONS[i]}
          className={tone(move)}
          {...tip(move === null ? UNKNOWN_HINT : undefined)}
        >
          {bps(move)}
        </td>
      ))}
      <td>
        <button
          type="button"
          className={styles.delete}
          aria-label="Delete mark"
          {...tip('Delete mark')}
          onClick={() => onRemove(mark.id)}
        >
          ×
        </button>
      </td>
    </tr>
  );
}
