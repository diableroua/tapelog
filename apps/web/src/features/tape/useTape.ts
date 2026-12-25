import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { statusOf, type SeriesRow } from '../../api';
import { useLive } from '../../hooks';
import type { Period } from '../../lib';
import { followTape, mergeTape, seriesQuery } from './queries';

interface Tape {
  rows?: SeriesRow[] | undefined;
  error?: string;
}

/** Stored series of the period, kept up to date by the live stream. rows is undefined while loading. */
export function useTape(market: number, minUsd: number, period: Period): Tape {
  const client = useQueryClient();
  const connections = useLive((live) => live.connections);
  const isLoading = useLive((live) => statusOf(live, market)?.loadingTs != null);
  const choice = { market, minUsd, period };
  const query = seriesQuery(choice, connections, isLoading);
  const { data: rows, failureReason } = useQuery(query);

  const key = JSON.stringify(query.queryKey);
  useEffect(
    () =>
      followTape(choice, (updates) =>
        client.setQueryData(query.queryKey, (shown) => shown && mergeTape(choice, shown, updates)),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key names everything read here
    [client, key],
  );

  return failureReason ? { error: String(failureReason) } : { rows };
}
