import { focusManager } from '@tanstack/react-query';

/** A query that is not repeated is tried again after this when it fails. */
const RETRY_MS = 5000;

interface Asked<T> {
  state: { data?: T | undefined };
}

/**
 * Options of a query repeated `everyMs(last)` after each answer, or no more when it gives null. `last` is the last
 * answer, undefined before the first. While the tab is hidden nothing is asked, not even for a new key: what is due
 * is asked for when the tab is shown again. An answer is dropped with its key, so old numbers never come back.
 */
export const polling = <T>(everyMs: (last: T | undefined) => number | null) => ({
  // Only the first request needs this: React Query itself holds back repeated ones and retries.
  enabled: ({ state }: Asked<T>) => state.data !== undefined || focusManager.isFocused(),
  refetchInterval: ({ state }: Asked<T>) => everyMs(state.data) ?? false,
  staleTime: ({ state }: Asked<T>) => everyMs(state.data) ?? Infinity,
  refetchOnWindowFocus: true,
  retryDelay: () => everyMs(undefined) ?? RETRY_MS,
  gcTime: 0,
});
