import { request, type Ticker, type Venue } from '../../api';

const CACHE_MS = 10 * 60_000;
/** How often parts of the screen ask again. The cache answers most of these. */
export const TICKERS_REFRESH_MS = 30_000;

const cache = new Map<string, { at: number; tickers: Promise<Ticker[]> }>();

/** Tickers of a venue. The coin search and every column ask for them, so a list is kept for 10 min. */
export function loadTickers(venue: Venue): Promise<Ticker[]> {
  const key = `${venue.exchange}:${venue.type}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.tickers;
  const tickers = request<Ticker[]>('tickers', { ...venue });
  cache.set(key, { at: Date.now(), tickers });
  // A failure is not kept: the next request tries again.
  tickers.catch(() => cache.get(key)?.tickers === tickers && cache.delete(key));
  return tickers;
}
