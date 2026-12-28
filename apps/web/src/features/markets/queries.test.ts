import { QueryObserver, dehydrate, environmentManager } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createQueryClient, type Market } from '../../api';
import { changeMarkets, coinsQuery, followLive, marketsQuery } from './queries';

// Without a window React Query takes this for a server, where nothing is repeated.
environmentManager.setIsServer(() => false);
const client = createQueryClient();

const market = (id: number) => ({ id, symbol: `C${id}USDT` }) as Market;
/** What the service records and the coins it has chosen. */
let recorded: Market[];
let volumeUsd: number;
/** The next answer about the markets waits for this, and tells what was recorded when it was asked. */
let held: Promise<void> | undefined;

beforeEach(() => {
  vi.useFakeTimers();
  client.mount();
  recorded = [market(1)];
  volumeUsd = 5;
  held = undefined;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.includes('/api/coins'))
        return Response.json({ coins: [{ base: 'BTC', volumeUsd }], checkedTs: 1, errors: [] });
      const answer = Response.json(recorded);
      await held;
      return answer;
    }),
  );
});
afterEach(() => {
  environmentManager.setIsServer(() => false);
  client.unmount();
  client.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const watch = async () => {
  const markets = new QueryObserver(client, marketsQuery);
  const coins = new QueryObserver(client, coinsQuery);
  const stops = [markets.subscribe(() => {}), coins.subscribe(() => {})];
  await vi.advanceTimersByTimeAsync(0);
  return {
    ids: () => markets.getCurrentResult().data?.map(({ id }) => id),
    markets: () => markets.getCurrentResult().data,
    volume: () => coins.getCurrentResult().data?.coins[0]?.volumeUsd,
    stop: () => stops.forEach((stop) => stop()),
  };
};

it('asks again every minute for what the server records, keeping what did not change', async () => {
  const screen = await watch();
  const first = screen.markets();
  volumeUsd = 6;
  await vi.advanceTimersByTimeAsync(59_999);
  expect(screen.volume()).toBe(5);
  await vi.advanceTimersByTimeAsync(1);
  expect(screen.volume()).toBe(6);
  expect(screen.markets()).toBe(first);

  recorded = [market(1), market(2)]; // the server started a ticker by itself
  await vi.advanceTimersByTimeAsync(60_000);
  expect(screen.ids()).toEqual([1, 2]);
  expect(screen.markets()![0]).toBe(first![0]);
  screen.stop();
});

it('does not bring back the list of before a start or stop of the user', async () => {
  const screen = await watch();
  const slow = Promise.withResolvers<void>();
  held = slow.promise;
  await vi.advanceTimersByTimeAsync(60_000); // asks, and the answer says: 1
  await changeMarkets(client, (old) => [...old, market(2)]);
  slow.resolve();
  await vi.advanceTimersByTimeAsync(0);
  expect(screen.ids()).toEqual([1, 2]);
  screen.stop();
});

it('asks at once when the live status names other markets than the list', async () => {
  followLive(client, '1'); // the list is not there yet: the first request brings it
  expect(fetch).not.toHaveBeenCalled();
  const screen = await watch();
  const asked = () =>
    vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes('markets'));
  followLive(client, null); // no message of the stream yet
  followLive(client, '1'); // the same markets
  await vi.advanceTimersByTimeAsync(0);
  expect(asked()).toHaveLength(1);

  recorded = [market(2), market(3)]; // the server stopped 1 and started two
  followLive(client, '2,3');
  await vi.advanceTimersByTimeAsync(0);
  expect(screen.ids()).toEqual([2, 3]);
  expect(asked()).toHaveLength(2);

  recorded = []; // the server stopped the last ones
  followLive(client, '');
  await vi.advanceTimersByTimeAsync(0);
  expect(screen.ids()).toEqual([]);
  screen.stop();
});

it('keeps the markets on the server until the page is written', async () => {
  environmentManager.setIsServer(() => true);
  const server = createQueryClient();
  await server.prefetchQuery(marketsQuery);
  await vi.advanceTimersByTimeAsync(1000); // the other requests of the page take a while
  expect(dehydrate(server).queries.map(({ queryKey }) => queryKey)).toEqual([['markets']]);
  server.clear();
});
