import { statusOf } from '../../../api';
import { useLive } from '../../../hooks';
import { bounds, time, type Period } from '../../../lib';
import { statusNotes } from '../helpers';
import styles from './StatusLine.module.css';

/** Connection, filling of gaps, start of the data and missing data: what the numbers below are based on. */
export function StatusLine({ market, period }: { market: number; period: Period }) {
  const isOnline = useLive((state) => state.online);
  const status = useLive((state) => statusOf(state, market));
  if (!isOnline)
    return (
      <p className={styles.line}>
        <span className="error">No connection to the local service</span>
      </p>
    );
  if (!status) return <p className={styles.line}>Connecting…</p>;

  const { from, to } = bounds(period, Date.now());
  return (
    <p className={styles.line}>
      <span className={status.connected ? 'up' : 'error'}>
        ● {status.connected ? 'Live' : 'Exchange disconnected'}
        {!status.connected && status.lastTs !== null && `, no data since ${time(status.lastTs)}`}
      </span>
      {statusNotes(status, from, to).map((note) => (
        <span key={note.text} className={note.tone}>
          {note.text}
        </span>
      ))}
    </p>
  );
}
