import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { request, type Market, type Venue } from '../../api';
import { useLive } from '../../hooks';
import { liveIdsOf } from './helpers';
import { changeMarkets, followLive, marketsQuery, venuesQuery } from './queries';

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
  const liveIds = useLive(({ status }) => liveIdsOf(status));
  useEffect(() => followLive(client, liveIds), [client, liveIds]);
}

/** Starts recording a ticker if needed. `onAdded` is called even when the column that asked is gone by then. */
export function useAddMarket(onAdded: (market: Market) => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ venue, symbol }: { venue: Venue; symbol: string }) =>
      request<Market>('markets', { ...venue, symbol }, 'POST'),
    onSuccess: async (added) => {
      await changeMarkets(client, (old) => [...old.filter(({ id }) => id !== added.id), added]);
      onAdded(added);
    },
  });
}

/** Stops recording a ticker. The answer is what is left. */
export function useStopMarket() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id }: Market) => request<Market[]>('markets', { market: id }, 'DELETE'),
    onSuccess: (left) => changeMarkets(client, () => left),
  });
}
