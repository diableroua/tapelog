import { vi } from 'vitest';

/** For tests: settles the promise while moving fake time on, so that waiting between requests takes no real time. */
export async function settle<T>(promise: Promise<T>): Promise<T> {
  // Handled at once, so that a rejection before the timers are done is not reported as unhandled.
  const result = promise.then(
    (value) => ({ value }),
    (error: unknown) => ({ error }),
  );
  await vi.runAllTimersAsync();
  const outcome = await result;
  if ('error' in outcome) throw outcome.error;
  return outcome.value;
}
