import { statusOf } from '../../../api';
import { useLive } from '../../../hooks';
import { bounds, time, type Period } from '../../../lib';
import { gapsIn, gapsText } from '../helpers';

/** A warning sign when the market has gaps in the period, is loading history or has an error; details on hover. */
export function StatusMark({ market, period }: { market: number; period: Period }) {
	const status = useLive((state) => statusOf(state, market));
	if (!status) return null;
	const { from, to } = bounds(period, Date.now());
	const gaps = gapsIn(status.gaps, from, to);
	const notes = [
		status.error && `${status.error}. Retrying`,
		status.loadingTs !== null && `Loading history: ${time(status.loadingTs, false)}`,
		gaps.length > 0 && `Missing in this period: ${gapsText(gaps)}`,
	].filter(Boolean);
	if (!notes.length) return null;
	return (
		<span class={status.error ? 'error' : 'warn'} title={notes.join('\n')} aria-label={notes.join('. ')}>
			⚠
		</span>
	);
}
