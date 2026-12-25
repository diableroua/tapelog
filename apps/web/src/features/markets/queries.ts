import { queryOptions } from '@tanstack/react-query';
import { request, type Market, type Ticker, type Venue } from '../../api';
// Read by the server too, which cannot load the hooks beside it.
import { polling } from '../../hooks/polling';

/** The terminal waits for these two at the start. After that only the user's own changes alter them. */
const ONCE = { staleTime: Infinity, gcTime: Infinity, retryDelay: 2000 };

/** Recorded tickers. */
export const marketsQuery = queryOptions({
  queryKey: ['markets'],
  queryFn: ({ signal }) => request<Market[]>('markets', {}, 'GET', signal),
  ...ONCE,
});

/** What the connected exchanges offer. */
export const venuesQuery = queryOptions({
  queryKey: ['venues'],
  queryFn: ({ signal }) => request<Venue[]>('venues', {}, 'GET', signal),
  ...ONCE,
});

const TICKERS_MS = 10 * 60_000;

/**
 * Tickers of a venue. The coin search and every column ask for them, so a list is kept for 10 min, also when nothing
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
