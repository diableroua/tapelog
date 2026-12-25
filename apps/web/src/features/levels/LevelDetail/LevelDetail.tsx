import { request, type SeriesRow, type VisitRow } from '../../../api';
import { Panel } from '../../../components';
import { usePolling } from '../../../hooks';
import { levelTitle, time, tone, usd } from '../../../lib';
import { toParams } from '../helpers';
import type { LevelQuery } from '../types';
import styles from './LevelDetail.module.css';

const REFRESH_MS = 15_000;
const RESULTS = { held: 'held', broken: 'broken', none: 'no reaction', unknown: 'unknown' };

interface Props {
  market: number;
  exchange: string;
  query: LevelQuery;
  /** The market's own level. */
  level: number;
  labels: boolean;
}

/** Every visit and the largest series of one level of one market. */
export function LevelDetail({ market, exchange, query, level, labels }: Props) {
  const { data, error } = usePolling(
    () =>
      request<{ visits: VisitRow[]; series: SeriesRow[] }>('level', {
        market,
        level,
        ...toParams(query, Date.now()),
      }),
    REFRESH_MS,
    JSON.stringify([market, level, query]),
  );
  return (
    <Panel
      title={
        <>
          {exchange} {levelTitle(level, query.step)}
        </>
      }
      empty={!data && !error && 'Loading…'}
      error={error}
    >
      <div className={styles.columns}>
        <table>
          <thead>
            <tr>
              <th>Visit</th>
              <th>From</th>
              <th>Result</th>
            </tr>
          </thead>
          <tbody>
            {data?.visits.map((visit) => (
              <tr key={visit.ts}>
                <td>{time(visit.ts)}</td>
                <td>{visit.approach === 1 ? 'below' : 'above'}</td>
                <td>{visit.result ? RESULTS[visit.result] : 'open'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <table>
          <thead>
            <tr>
              <th>Largest series</th>
              <th>USD</th>
              {labels && <th>Label</th>}
            </tr>
          </thead>
          <tbody>
            {data?.series.map((series) => (
              <tr key={`${series.knownTs}:${series.side}`}>
                <td>{time(series.knownTs)}</td>
                <td className={tone(series.side)}>{usd(series.usd)}</td>
                {labels && <td>{series.label}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
