import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};

/**
 * False on the server and while React takes over its page, true from the next draw, before the screen changes. What
 * only the browser knows (saved filters, the clock, the time zone) is drawn after it: the server cannot draw the same.
 */
export const useIsHydrated = () =>
  useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
