import { useSyncExternalStore } from 'react';
import { liveStream, type LiveState } from '../api';

/** Outside the hook: another function at the next redraw would subscribe again. */
const subscribe = (listener: () => void) => liveStream.subscribe(listener);

/** Reads a part of the live state and redraws only when that part changes. See `useStore` for what `select` returns. */
export const useLive = <T>(select: (state: LiveState) => T): T =>
  useSyncExternalStore(subscribe, () => select(liveStream.state));
