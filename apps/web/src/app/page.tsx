import { HydrationBoundary, dehydrate } from '@tanstack/react-query';
import { connection } from 'next/server';
// The queries alone: the index of a feature also has components, which run in the browser.
import { createQueryClient } from '../api/createQueryClient';
import { layoutQuery } from '../features/layout/queries';
import { exchangesQuery, marketsQuery } from '../features/markets/queries';
import { App } from './App';
import { Providers } from './Providers';

/**
 * Asks the service for what the terminal starts with and sends it inside the page, so that the browser draws the
 * windows before any script. The browser asks again at once only for the layout, see `layoutStateOf`, and a minute
 * later for the tickers, which the service changes by itself. What the service does not answer is left out: the browser
 * asks for it and says that it is connecting. Prices, levels and tapes are live, and only the browser asks for them.
 */
export default async function Page() {
  await connection(); // drawn for each request, not once at the build
  const client = createQueryClient();
  await Promise.all([
    client.prefetchQuery(marketsQuery),
    client.prefetchQuery(exchangesQuery),
    client.prefetchQuery(layoutQuery),
  ]);
  return (
    <Providers>
      <HydrationBoundary state={dehydrate(client)}>
        <App />
      </HydrationBoundary>
    </Providers>
  );
}
