import { setImmediate } from 'node:timers/promises';
import { DAY } from '@tapelog/core';
import { vi } from 'vitest';
import type { Feed } from '../feed/Feed.ts';

/** Where the frozen clock starts: after the trades of the tests, so that the gaps of the status cover them. */
export const CLOCK_START = 10 * DAY;

/** Time passed since the clock was frozen. A test moves it on by adding to it. */
export const clock = { passedMs: 0 };

/** Stops the clock: time passes only when a test says so, so results do not depend on how fast the machine is. */
export function freezeClock(startTs = CLOCK_START) {
  clock.passedMs = 0;
  vi.spyOn(Date, 'now').mockImplementation(() => startTs + clock.passedMs);
}

/**
 * Flushes like the service does until nothing is loading or ranked. The feed waits for nothing but its own
 * steps, so a turn of the event loop is enough between flushes: a 1 ms timer takes 15 ms on Windows.
 */
export async function idle(feed: Pick<Feed, 'flush' | 'status'>) {
  for (let i = 0; i < 20 || feed.status().loadingTs !== null; i++) {
    feed.flush();
    await setImmediate();
  }
}
