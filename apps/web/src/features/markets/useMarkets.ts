import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useLive } from '../../hooks';
import { liveIdsOf } from './helpers';
import { followLive, marketsQuery, venuesQuery } from './queries';

/** Recorded tickers and the venues of connected exchanges. Undefined until the service answers. */
export function useMarkets() {
  const { data: markets } = useQuery(marketsQuery);
  const { data: venues } = useQuery(venuesQuery);
  return { markets, venues };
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
