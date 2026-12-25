import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { liveStream, request, statusOf, type SeriesRow } from '../../api';
import { polling, useLive } from '../../hooks';
import { bounds, type Period } from '../../lib';
import { MAX_ROWS } from './constants';
import { mergeRows } from './helpers';

interface Tape {
  rows?: SeriesRow[] | undefined;
  error?: string;
}

/** Stored series of the period, kept up to date by the live stream. rows is undefined while loading. */
export function useTape(market: number, minUsd: number, period: Period): Tape {
  const client = useQueryClient();
  // Updates may have been missed before a connection, and labels appear when history has been loaded: a change of
  // either is another key, so the tape is read again.
  const connections = useLive((live) => live.connections);
  const isLoading = useLive((live) => statusOf(live, market)?.loadingTs != null);
  const tape = JSON.stringify([market, minUsd, period]);
  const queryKey = useMemo(
    () => ['series', tape, connections, isLoading],
    [tape, connections, isLoading],
  );

  /** Calls `onRows` with the live series that belong to this tape. */
  const follow = (onRows: (rows: SeriesRow[]) => void) =>
    liveStream.subscribe((_, series) => {
      const own = series.filter((row) => row.market === market && row.usd >= minUsd);
      if (own.length) onRows(own);
    });
  const merge = (rows: SeriesRow[], updates: SeriesRow[]) =>
    mergeRows(rows, updates, period.name !== 'custom', MAX_ROWS);

  const { data: rows, failureReason } = useQuery({
    queryKey,
    queryFn: async ({ signal }) => {
      /** Updates that arrive before the stored rows. */
      const early: SeriesRow[] = [];
      const stop = follow((updates) => early.push(...updates));
      try {
        const params = { market, minUsd, ...bounds(period, Date.now() + 60_000) };
        const stored = await request<SeriesRow[]>('series', params, 'GET', signal);
        return merge(stored.slice(0, MAX_ROWS), early);
      } finally {
        stop();
      }
    },
    // The same tape read again: its rows stay until the new ones are here.
    placeholderData: (shown, previous) => (previous?.queryKey[1] === tape ? shown : undefined),
    // `mergeRows` keeps the rows that did not change. React Query would compare them by their place in the list, and
    // give copies of all when a new row comes on top.
    structuralSharing: false,
    ...polling<SeriesRow[]>(() => null),
  });

  useEffect(
    () =>
      follow((updates) =>
        client.setQueryData<SeriesRow[]>(queryKey, (shown) => shown && merge(shown, updates)),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key names everything `follow` and `merge` read
    [client, queryKey],
  );

  return failureReason ? { error: String(failureReason) } : { rows };
}
