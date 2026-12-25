import { QueryObserver, environmentManager } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createQueryClient } from '../../api';
import { levelsQuery } from './queries';

// Without a window React Query takes this for a server, where nothing is repeated.
environmentManager.setIsServer(() => false);
const HOUR = 3600_000;
const END = 10 * HOUR;
const query = {
  period: { name: 'custom' as const, from: END - HOUR, to: END },
  step: 50,
  xBps: 20,
  horizonMin: 60,
};
const client = createQueryClient();
const load = vi.fn<typeof fetch>();
const answer = () => new Response('{"columns":[],"summary":[]}');

/** Shows the levels from this moment on. Returns what ends it. */
function show(now: number) {
  vi.setSystemTime(now);
  return new QueryObserver(client, levelsQuery([1], query)).subscribe(() => {});
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', load.mockReset());
});
afterEach(() => {
  client.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('asks again when the period ended between a request and its answer, and then no more', async () => {
  const late = Promise.withResolvers<Response>();
  load.mockReturnValueOnce(late.promise).mockImplementation(async () => answer());
  const stop = show(END - 500);
  await vi.advanceTimersByTimeAsync(1000);
  late.resolve(answer());
  await vi.advanceTimersByTimeAsync(0);
  expect(load).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(3000); // the last half a second is missing in the first answer
  expect(load).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(HOUR);
  expect(load).toHaveBeenCalledTimes(2);
  stop();
});

it('tries again after 5 s when the levels of a period that has ended do not load', async () => {
  load.mockRejectedValueOnce(new Error('refused')).mockImplementation(async () => answer());
  const stop = show(END + HOUR);
  await vi.advanceTimersByTimeAsync(4999);
  expect(load).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(load).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(HOUR);
  expect(load).toHaveBeenCalledTimes(2);
  stop();
});
