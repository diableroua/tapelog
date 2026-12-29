import { QueryObserver, dehydrate, environmentManager } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createQueryClient, type Market } from '../../api';
import { coinsQuery, followLive, marketsQuery } from './queries';

// Without a window React Query takes this for a server, where nothing is repeated.
environmentManager.setIsServer(() => false);
const client = createQueryClient();

const market = (id: number) => ({ id, symbol: `C${id}USDT` }) as Market;
/** What the service records and the coins it has chosen. */
let recorded: Market[];
let volumeUsd: number;

beforeEach(() => {
  vi.useFakeTimers();
  client.mount();
  recorded = [market(1)];
  volumeUsd = 5;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.includes('/api/coins'))
        return Response.json({ coins: [{ base: 'BTC', volumeUsd }], checkedTs: 1, errors: [] });
      return Response.json(recorded);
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
    coins: () => coins.getCurrentResult().data,
    volume: () => coins.getCurrentResult().data?.coins[0]?.volumeUsd,
    stop: () => stops.forEach((stop) => stop()),
  };
};

const asked = (path: string) =>
  vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes(`/api/${path}`)).length;

it('asks for the tickers and the coins every minute, and keeps a list that did not change', async () => {
  const screen = await watch();
  const first = [screen.markets(), screen.coins()];
  expect(first).toEqual([[market(1)], expect.objectContaining({ checkedTs: 1 })]);
  const counts = () => [asked('markets'), asked('coins')];
  expect(counts()).toEqual([1, 1]);
  await vi.advanceTimersByTimeAsync(59_999);
  expect(counts()).toEqual([1, 1]);
  await vi.advanceTimersByTimeAsync(1);
  expect(counts()).toEqual([2, 2]);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(counts()).toEqual([3, 3]);
  // The answers were new objects with the same values.
  expect(screen.markets()).toBe(first[0]);
  expect(screen.coins()).toBe(first[1]);
  screen.stop();
});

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

it('asks at once when the live status names other markets than the list', async () => {
  followLive(client, '1'); // the list is not there yet: the first request brings it
  expect(fetch).not.toHaveBeenCalled();
  const screen = await watch();
  followLive(client, null); // no message of the stream yet
  followLive(client, '1'); // the same markets
  await vi.advanceTimersByTimeAsync(0);
  expect(asked('markets')).toBe(1);

  recorded = [market(2), market(3)]; // the server stopped 1 and started two
  followLive(client, '2,3');
  await vi.advanceTimersByTimeAsync(0);
  expect(screen.ids()).toEqual([2, 3]);
  expect(asked('markets')).toBe(2);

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
