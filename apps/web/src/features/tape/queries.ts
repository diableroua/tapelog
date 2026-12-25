import { queryOptions } from '@tanstack/react-query';
import { liveStream, request, type SeriesRow } from '../../api';
import { polling } from '../../hooks/polling';
import { bounds, type Period } from '../../lib';
import { MAX_ROWS } from './constants';
import { mergeRows } from './helpers';

export interface TapeChoice {
  market: number;
  minUsd: number;
  period: Period;
}

/** Calls `onRows` with the live series that belong to a tape. Returns what ends it. */
export const followTape = ({ market, minUsd }: TapeChoice, onRows: (rows: SeriesRow[]) => void) =>
  liveStream.subscribe((_, series) => {
    const own = series.filter((row) => row.market === market && row.usd >= minUsd);
    if (own.length) onRows(own);
  });

/** The rows of a tape with its live series. A fixed period gets no new rows. */
export const mergeTape = ({ period }: TapeChoice, rows: SeriesRow[], updates: SeriesRow[]) =>
  mergeRows(rows, updates, period.name !== 'custom', MAX_ROWS);

/**
 * Stored series of a tape. Updates may have been missed before a connection, and labels appear when history has been
 * loaded: a change of either is another key, so the tape is read again.
 */
export const seriesQuery = (choice: TapeChoice, connections: number, isLoading: boolean) => {
  const { market, minUsd, period } = choice;
  const tape = JSON.stringify([market, minUsd, period]);
  return queryOptions({
    queryKey: ['series', tape, connections, isLoading],
    queryFn: async ({ signal }) => {
      /** Updates that arrive before the stored rows. */
      const early: SeriesRow[] = [];
      const stop = followTape(choice, (updates) => early.push(...updates));
      try {
        const params = { market, minUsd, ...bounds(period, Date.now() + 60_000) };
        const stored = await request<SeriesRow[]>('series', params, 'GET', signal);
        return mergeTape(choice, stored.slice(0, MAX_ROWS), early);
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
};
