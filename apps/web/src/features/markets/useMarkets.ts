import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useLive } from '../../hooks';
import { liveIdsOf } from './helpers';
import { exchangesQuery, followLive, marketsQuery } from './queries';

/** Recorded tickers and the names of connected exchanges. Undefined until the service answers. */
export function useMarkets() {
  const { data: markets } = useQuery(marketsQuery);
  const { data: exchanges } = useQuery(exchangesQuery);
  return { markets, exchanges };
}

/**
 * Keeps the recorded tickers in step with the live status, which names them twice a second. Only for what the browser
 * alone draws: the live stream has nothing for the server.
 */
export function useFollowMarkets() {
  const client = useQueryClient();
  const liveIds = useLive(liveIdsOf);
  useEffect(() => followLive(client, liveIds), [client, liveIds]);
}
