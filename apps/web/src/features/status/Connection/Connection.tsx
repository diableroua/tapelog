import { statusOf } from '../../../api';
import { tip } from '../../../components';
import { useLive } from '../../../hooks';

function textOf(isOnline: boolean, connected: boolean | undefined) {
  if (!isOnline) return 'No connection to the local service';
  if (connected === undefined) return 'Connecting…';
  return connected ? 'Live' : 'Exchange disconnected';
}

function toneOf(isOnline: boolean, connected: boolean | undefined) {
  if (!isOnline || connected === false) return 'error';
  return connected ? 'up' : 'dim';
}

/** A dot: green while the market's trades arrive live, red when the exchange or the service is not connected. */
export function Connection({ market }: { market: number }) {
  const isOnline = useLive((state) => state.online);
  const connected = useLive((state) => statusOf(state, market)?.connected);
  const text = textOf(isOnline, connected);
  return (
    <span className={toneOf(isOnline, connected)} role="img" aria-label={text} {...tip(text)}>
      ●
    </span>
  );
}
