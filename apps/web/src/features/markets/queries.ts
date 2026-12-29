import { queryOptions, type QueryClient } from '@tanstack/react-query';
import { request, type CoinsView, type Market, type Ticker, type Venue } from '../../api';
// Read by the server too, which cannot load the hooks beside it.
import { polling } from '../../hooks/polling';
import { liveIdsOf } from './helpers';

/** The terminal waits for the markets and the venues at the start. */
const RETRY_MS = 2000;
/** The service starts and stops tickers by itself, so what it records is asked for again after this. */
const RECORDED_MS = 60_000;

/** Recorded tickers. */
export const marketsQuery = queryOptions({
  queryKey: ['markets'],
  queryFn: ({ signal }) => request<Market[]>('markets', {}, 'GET', signal),
  ...polling<Market[]>(() => RECORDED_MS),
  // Kept: without this the server drops its answer before the page is written.
  gcTime: Infinity,
  retryDelay: RETRY_MS,
});

/** The coins recorded by their turnover. */
export const coinsQuery = queryOptions({
  queryKey: ['coins'],
  queryFn: ({ signal }) => request<CoinsView>('coins', {}, 'GET', signal),
  ...polling<CoinsView>(() => RECORDED_MS),
  retryDelay: RETRY_MS,
});

/** What the connected exchanges offer. It does not change while the service runs. */
export const venuesQuery = queryOptions({
  queryKey: ['venues'],
  queryFn: ({ signal }) => request<Venue[]>('venues', {}, 'GET', signal),
  staleTime: Infinity,
  gcTime: Infinity,
  retryDelay: RETRY_MS,
});

const TICKERS_MS = 10 * 60_000;

/**
 * Tickers of a venue, for their turnover. Every column asks for them, so a list is kept for 10 min, also when nothing
 * shows it. That is why the request does not take the signal: one nobody waits for any more still fills the list.
 */
export const tickersQuery = (venue: Venue) =>
  queryOptions({
    queryKey: ['tickers', venue.exchange, venue.type],
    queryFn: () => request<Ticker[]>('tickers', { ...venue }),
    ...polling<Ticker[]>(() => TICKERS_MS),
    gcTime: TICKERS_MS,
    retryDelay: 30_000,
  });

/**
 * Asks for the recorded tickers at once when the live status names others than the list has: see liveIdsOf. To be called
 * once for each change of the status, so that a difference which stays asks only once. The poll stays as a net.
 */
export function followLive(client: QueryClient, liveIds: string | null) {
  const listed = client.getQueryData(marketsQuery.queryKey);
  if (liveIds === null || !listed) return;
  if (liveIds !== liveIdsOf({ isReported: true, status: listed.map(({ id }) => ({ market: id })) }))
    void client.invalidateQueries({ queryKey: marketsQuery.queryKey });
}
