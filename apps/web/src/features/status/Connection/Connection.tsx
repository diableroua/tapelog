import { statusOf } from '../../../api';
import { tip } from '../../../components';
import { useLive } from '../../../hooks';

/** A dot: green while the market's trades arrive live, red when the exchange or the service is not connected. */
export function Connection({ market }: { market: number }) {
  const isOnline = useLive((state) => state.online);
  const connected = useLive((state) => statusOf(state, market)?.connected);
  const text = !isOnline
    ? 'No connection to the local service'
    : connected === undefined
      ? 'Connecting…'
      : connected
        ? 'Live'
        : 'Exchange disconnected';
  return (
    <span
      class={!isOnline || connected === false ? 'error' : connected ? 'up' : 'dim'}
      role="img"
      aria-label={text}
      {...tip(text)}
    >
      ●
    </span>
  );
}
