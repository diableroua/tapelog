import { MARK_FEES_BPS } from '@tapelog/core';
import { Fragment } from 'react';
import type { MarksView } from '../../../api';
import { tip } from '../../../components';
import { bps, tone } from '../../../lib';
import { HORIZONS } from '../constants';
import { share } from '../helpers';

const MEAN_HINT = `Mean move in the expected direction minus ${MARK_FEES_BPS} bps of fees. Counts only marks with known results`;
const SHARE_HINT = `Share of marks that are above zero after ${MARK_FEES_BPS} bps of fees`;

/** Mean and share of correct marks, of the ticker and of all tickers. */
export function MarksSummary({ own, all }: Pick<MarksView, 'own' | 'all'>) {
  const groups = [
    { stats: own, meanName: `Mean after ${MARK_FEES_BPS} bps fees`, shareName: 'Correct' },
    { stats: all, meanName: 'All tickers: mean', shareName: 'All tickers: correct' },
  ];
  return groups.map(({ stats, meanName, shareName }) => (
    <Fragment key={meanName}>
      <tr {...tip(MEAN_HINT)}>
        <td colSpan={3}>{meanName}</td>
        {stats.map(({ mean, count }, i) => (
          <td key={HORIZONS[i]} className={tone(mean)}>
            {bps(mean)} <small>({count})</small>
          </td>
        ))}
        <td />
      </tr>
      <tr {...tip(SHARE_HINT)}>
        <td colSpan={3}>{shareName}</td>
        {stats.map(({ correct }, i) => (
          <td key={HORIZONS[i]}>{share(correct)}</td>
        ))}
        <td />
      </tr>
    </Fragment>
  ));
}
