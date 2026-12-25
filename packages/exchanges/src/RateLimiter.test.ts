import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RateLimiter } from './RateLimiter.ts';

beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }));
afterEach(() => vi.useRealTimers());

it('spaces requests and respects a pause', async () => {
  const limiter = new RateLimiter(600);
  const times: number[] = [];
  const wait = () =>
    limiter.wait().then(() => {
      times.push(Date.now() - 1_000_000);
    });
  const first = Promise.all([wait(), wait(), wait()]);
  await vi.advanceTimersByTimeAsync(1200);
  await first;
  limiter.pause(5000);
  const last = wait();
  await vi.advanceTimersByTimeAsync(5000);
  await last;
  expect(times).toEqual([0, 600, 1200, 6200]);
});
