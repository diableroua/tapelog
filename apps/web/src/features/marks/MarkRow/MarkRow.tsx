import type { Mark } from '../../../api';
import { tip } from '../../../components';
import { bps, exactPrice, time, tone } from '../../../lib';
import { HORIZONS } from '../constants';

const UNKNOWN_HINT =
  'Not known yet, no trade within 10 s of the needed time, or too old: prices are kept for 7 days';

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
