import { statusOf } from '../../../api';
import { useLive } from '../../../hooks';
import { bounds, time, type Period } from '../../../lib';
import { gapsIn } from '../helpers';
import styles from './StatusLine.module.css';

const SHOWN_GAPS = 3;

/** Connection, loading progress and missing data: what the numbers below are based on. */
export function StatusLine({ market, period }: { market: number; period: Period }) {
	const isOnline = useLive((state) => state.online);
	const status = useLive((state) => statusOf(state, market));
	if (!isOnline)
		return (
			<p class={styles.line}>
				<span class="error">No connection to the local service</span>
			</p>
		);
	if (!status) return <p class={styles.line}>Connecting…</p>;

	const { from, to } = bounds(period, Date.now());
	const gaps = gapsIn(status.gaps, from, to);
	const listed = gaps.slice(0, SHOWN_GAPS).map((gap) => `${time(gap.fromTs, false)} – ${time(gap.toTs, false)}`);
	return (
		<p class={styles.line}>
			<span class={status.connected ? 'up' : 'error'}>
				● {status.connected ? 'Live' : 'Exchange disconnected'}
				{!status.connected && status.lastTs !== null && `, no data since ${time(status.lastTs)}`}
			</span>
			{status.connected && status.lastTs === null && (
				<span>Waiting for the first trade, history loads after it</span>
			)}
			{status.loadingTs !== null && <span>Loading history: {time(status.loadingTs, false)}</span>}
			{gaps.length > 0 && (
				<span class="warn">
					Missing in this period: {listed.join(', ')}
					{gaps.length > SHOWN_GAPS && ` and ${gaps.length - SHOWN_GAPS} more`}
				</span>
			)}
			{status.error && <span class="error">{status.error}. Retrying</span>}
		</p>
	);
}
