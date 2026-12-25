import { QueryObserver, environmentManager } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createQueryClient } from './createQueryClient';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const query = { queryKey: ['a'], retryDelay: 1000 };

it('asks in the browser until the service answers, however often it fails', async () => {
  environmentManager.setIsServer(() => false);
  const client = createQueryClient();
  const load = vi.fn(async () => {
    if (load.mock.calls.length <= 20) throw new Error('refused');
    return 'answer';
  });
  const observer = new QueryObserver(client, { ...query, queryFn: load });
  const stop = observer.subscribe(() => {});
  await vi.advanceTimersByTimeAsync(19_999);
  // `error` stays empty: the screen reads `failureReason`.
  expect(observer.getCurrentResult()).toMatchObject({
    data: undefined,
    error: null,
    failureReason: new Error('refused'),
  });
  await vi.advanceTimersByTimeAsync(1);
  expect(observer.getCurrentResult()).toMatchObject({ data: 'answer', failureReason: null });
  expect(load).toHaveBeenCalledTimes(21);
  stop();
  client.clear();
});

it('asks once on the server, so that the page does not wait', async () => {
  environmentManager.setIsServer(() => true);
  const client = createQueryClient();
  const load = vi.fn(() => Promise.reject(new Error('refused')));
  const asked = client.prefetchQuery({ ...query, queryFn: load });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(load).toHaveBeenCalledTimes(1);
  await asked;
  expect(client.getQueryData(query.queryKey)).toBe(undefined);
});
