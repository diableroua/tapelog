import { QueryObserver, environmentManager } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createQueryClient, type SeriesRow } from '../../api';
import { seriesQuery } from './queries';

// Without a window React Query takes this for a server, where nothing is repeated.
environmentManager.setIsServer(() => false);
const client = createQueryClient();
const choice = { market: 1, minUsd: 0, period: { name: '1h' as const } };
const row = (knownTs: number) => ({ market: 1, knownTs, side: 1, usd: 5 }) as SeriesRow;
/** What the service has stored, from the newest. */
let stored: SeriesRow[];

class FakeSource {
  static opened: FakeSource[] = [];

  onmessage = (_: { data: string }) => {};

  close = vi.fn();

  constructor() {
    FakeSource.opened.push(this);
  }
}
const send = (series: SeriesRow[]) =>
  FakeSource.opened[0]!.onmessage({ data: JSON.stringify({ status: [], series }) });

beforeEach(() => {
  vi.useFakeTimers();
  FakeSource.opened = [];
  vi.stubGlobal('EventSource', FakeSource);
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(stored)));
});
afterEach(() => {
  client.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('reads the tape again after a new connection and after loading, keeping its rows meanwhile', async () => {
  stored = [row(1)];
  const observer = new QueryObserver(client, seriesQuery(choice, 1, true));
  const stop = observer.subscribe(() => {});
  const known = () => observer.getCurrentResult().data?.map(({ knownTs }) => knownTs);
  await vi.advanceTimersByTimeAsync(0);
  expect(known()).toEqual([1]);

  stored = [row(2), row(1)]; // 2 came while there was no connection
  observer.setOptions(seriesQuery(choice, 2, true));
  expect(known()).toEqual([1]);
  await vi.advanceTimersByTimeAsync(0);
  expect(known()).toEqual([2, 1]);

  stored = [row(3), row(2), row(1)];
  observer.setOptions(seriesQuery(choice, 2, false));
  await vi.advanceTimersByTimeAsync(0);
  expect(known()).toEqual([3, 2, 1]);

  observer.setOptions(seriesQuery({ ...choice, minUsd: 1 }, 2, false));
  expect(known()).toBe(undefined); // another tape: its rows are not known yet
  stop();
});

it('keeps the series that arrive while the stored rows are loading, then stops listening', async () => {
  let answer = (_: Response) => {};
  vi.stubGlobal(
    'fetch',
    () =>
      new Promise<Response>((resolve) => {
        answer = resolve;
      }),
  );
  const rows = client.fetchQuery(seriesQuery({ ...choice, minUsd: 5 }, 1, false));
  await vi.advanceTimersByTimeAsync(0);
  send([row(2), { ...row(3), usd: 4 }, { ...row(4), market: 2 }]); // too small, of another market
  answer(new Response(JSON.stringify([row(1)])));
  expect((await rows).map(({ knownTs }) => knownTs)).toEqual([2, 1]);
  expect(FakeSource.opened[0]!.close).toHaveBeenCalledOnce(); // the stream closes when nobody listens
});
