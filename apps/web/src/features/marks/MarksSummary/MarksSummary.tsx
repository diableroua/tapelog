import type { Mark } from '../../../api';
import { tip } from '../../../components';
import { bps, tone } from '../../../lib';
import { FEES_BPS, HORIZONS } from '../constants';
import { meanAfterFees } from '../helpers';

const HINT = `Mean move in the expected direction minus ${FEES_BPS} bps of fees. Counts only marks with known results, those of about the last 7 days`;

export function MarksSummary({ marks }: { marks: Mark[] }) {
  return (
    <tr {...tip(HINT)}>
      <td colSpan={3}>Mean after {FEES_BPS} bps fees</td>
      {HORIZONS.map((horizon, i) => {
        const { mean, count } = meanAfterFees(marks, i, FEES_BPS);
        return (
          <td key={horizon} className={tone(mean)}>
            {bps(mean)} <small>({count})</small>
          </td>
        );
      })}
      <td />
    </tr>
  );
}
