import { useRef } from 'react';
import type { SeriesRow } from '../../../api';
import { Panel, tip } from '../../../components';
import { useHover } from '../../../hooks';
import { DROP } from '../constants';
import { isAtLevel, markedNote, rowKey } from '../helpers';
import { TapeRow } from '../TapeRow';
import type { Highlight } from '../types';
import { usePause } from '../usePause';
import styles from './TapeTable.module.css';

const RETENTION_HINT = 'Move from the price before the series, bps in its direction';

interface Props {
  /** undefined while loading. */
  rows: SeriesRow[] | undefined;
  error: string | undefined;
  tickSize: number;
  labels: boolean;
  highlight: Highlight | null;
}

function markOf(row: SeriesRow, highlight: Highlight | null) {
  if (!highlight) return null;
  const { step, shift, level, isChosen } = highlight;
  if (!isAtLevel(row.lastPrice, step, shift, level)) return null;
  return isChosen ? 'chosen' : 'pointed';
}

/** Stands still while the pointer is over it. */
export function TapeTable({ rows: loaded, error, tickSize, labels, highlight }: Props) {
  const { rows, isPaused, waiting, pause, resume } = usePause(loaded ?? []);
  const scroller = useRef<HTMLDivElement>(null);
  useHover(scroller, { onEnter: pause, onLeave: resume });
  return (
    <Panel
      title={
        <>
          {highlight ? (
            <small className={highlight.isChosen ? styles.chosen : styles.pointed}>
              {markedNote(highlight)}
            </small>
          ) : (
            <small>Series of market orders, top 10% by size</small>
          )}
          {isPaused && (
            <span className={`${styles.paused} warn`}>
              Paused{waiting > 0 && `, ${waiting} new`}
            </span>
          )}
        </>
      }
      empty={!rows.length && !error && (loaded ? 'No series of this size yet' : 'Loading…')}
      error={error}
      scrollRef={scroller}
    >
      <div className={styles.tape}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Time</th>
              <th>Side</th>
              <th {...tip('Size of the series. Bold: the largest 1% over 24 h')}>USD</th>
              <th>Price</th>
              <th {...tip('Move made by the series, bps in its direction')}>Effect</th>
              <th
                {...tip('Percentile of the effect among series of similar size over 24 h')}
                data-drop={DROP.efficiency}
              >
                Eff.
              </th>
              <th {...tip(RETENTION_HINT)} data-drop={DROP.retention[0]}>
                10s
              </th>
              <th {...tip(RETENTION_HINT)} data-drop={DROP.retention[1]}>
                1m
              </th>
              <th {...tip(RETENTION_HINT)}>5m</th>
              {labels && <th className={styles.label}>Label</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <TapeRow
                key={rowKey(row)}
                row={row}
                tickSize={tickSize}
                labels={labels}
                mark={markOf(row, highlight)}
              />
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
