import { QueryObserver, environmentManager, focusManager } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createQueryClient } from '../api';
import { polling } from './polling';

// Without a window React Query takes this for a server, where nothing is repeated.
environmentManager.setIsServer(() => false);
const client = createQueryClient();

beforeEach(() => {
  vi.useFakeTimers();
  client.mount();
});
afterEach(() => {
  focusManager.setFocused(undefined);
  client.unmount();
  client.clear();
  vi.useRealTimers();
});

/** Lets the answer of the last request arrive. */
const answer = () => vi.advanceTimersByTimeAsync(0);

/** Watches a query as a component does. `load` answers the number of the call. */
async function watch(everyMs: (last: number | undefined) => number | null, key = 'a') {
  const load = vi.fn(async (_: { signal: AbortSignal }) => load.mock.calls.length);
  const options = (name: string) => ({
    queryKey: [name],
    queryFn: load,
    ...polling<number>(everyMs),
  });
  const observer = new QueryObserver(client, options(key));
  const stop = observer.subscribe(() => {});
  await answer();
  return { load, stop, observer, setKey: (name: string) => observer.setOptions(options(name)) };
}

it('asks again a while after each answer, and no more once there is nothing to wait for', async () => {
  const { load, stop } = await watch((last) => (last === 3 ? null : 1000));
  await vi.advanceTimersByTimeAsync(999);
  expect(load).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(load).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(load).toHaveBeenCalledTimes(3);
  stop();
});

it('asks nothing while the tab is hidden, and what is due when it is shown', async () => {
  const { load, stop } = await watch(() => 1000);
  await vi.advanceTimersByTimeAsync(400);
  focusManager.setFocused(false);
  focusManager.setFocused(true);
  await answer();
  expect(load).toHaveBeenCalledTimes(1); // not due yet
  focusManager.setFocused(false);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(load).toHaveBeenCalledTimes(1);
  focusManager.setFocused(true);
  await answer();
  expect(load).toHaveBeenCalledTimes(2);
  stop();
});

it('does not ask for a new key in a hidden tab before it is shown', async () => {
  focusManager.setFocused(false);
  const { load, stop, setKey } = await watch(() => 1000);
  await vi.advanceTimersByTimeAsync(5000);
  setKey('b');
  await vi.advanceTimersByTimeAsync(5000);
  expect(load).not.toHaveBeenCalled();
  focusManager.setFocused(true);
  await answer();
  expect(load).toHaveBeenCalledTimes(1);
  stop();
});

it('aborts the request of the old key and drops its answer', async () => {
  const { load, stop, observer, setKey } = await watch(() => 1000);
  const late = Promise.withResolvers<number>();
  let old: AbortSignal | undefined;
  load.mockImplementationOnce(({ signal }) => {
    old = signal;
    return late.promise;
  });
  await vi.advanceTimersByTimeAsync(1000);
  expect(old?.aborted).toBe(false);
  setKey('b');
  expect(old?.aborted).toBe(true);
  expect(observer.getCurrentResult().data).toBe(undefined);
  await answer();
  late.resolve(-1);
  await answer();
  expect(observer.getCurrentResult().data).toBe(3);
  setKey('a');
  expect(observer.getCurrentResult().data).toBe(undefined); // forgotten, not shown again
  stop();
});

it('keeps the last answer and tells the error until a retry succeeds', async () => {
  const { load, stop, observer } = await watch(() => 1000);
  load.mockRejectedValueOnce(new Error('refused'));
  await vi.advanceTimersByTimeAsync(1000);
  expect(observer.getCurrentResult()).toMatchObject({
    data: 1,
    failureReason: new Error('refused'),
  });
  await vi.advanceTimersByTimeAsync(1000);
  expect(observer.getCurrentResult()).toMatchObject({ data: 3, failureReason: null });
  stop();
});

it('tries again after 5 s what is asked for only once', async () => {
  const { load, stop, setKey } = await watch(() => null);
  load.mockRejectedValueOnce(new Error('refused'));
  setKey('b');
  await answer();
  await vi.advanceTimersByTimeAsync(4999);
  expect(load).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(load).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(load).toHaveBeenCalledTimes(3);
  stop();
});
