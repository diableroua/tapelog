import { useEffect, useState } from 'react';
import { liveStream, request, statusOf, type SeriesRow } from '../../api';
import { useLive } from '../../hooks';
import { bounds, type Period } from '../../lib';
import { MAX_ROWS } from './constants';
import { mergeRows } from './helpers';

const RETRY_MS = 5000;

interface Tape {
  rows?: SeriesRow[];
  error?: string;
}

/** Stored series of the period, kept up to date by the live stream. rows is undefined while loading. */
export function useTape(market: number, minUsd: number, period: Period): Tape {
  const key = JSON.stringify([market, minUsd, period]);
  const [state, setState] = useState<Tape & { key: string }>();
  const [attempt, setAttempt] = useState(0);
  const connections = useLive((live) => live.connections);
  // Labels appear when history has been loaded, so the tape is read again.
  const isLoading = useLive((live) => statusOf(live, market)?.loadingTs != null);

  useEffect(() => {
    let isActive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    /** Updates that arrive before the stored rows. */
    let early: SeriesRow[] | null = [];
    const apply = (rows: SeriesRow[], updates: SeriesRow[]) =>
      mergeRows(rows, updates, period.name !== 'custom', MAX_ROWS);

    const unsubscribe = liveStream.subscribe((_, series) => {
      const updates = series.filter((row) => row.market === market && row.usd >= minUsd);
      if (!updates.length) return;
      if (early) early.push(...updates);
      else setState((old) => old?.rows && { ...old, rows: apply(old.rows, updates) });
    });
    request<SeriesRow[]>('series', { market, minUsd, ...bounds(period, Date.now() + 60_000) })
      .then((rows) => {
        if (!isActive) return;
        setState({ key, rows: apply(rows.slice(0, MAX_ROWS), early ?? []) });
        early = null;
      })
      .catch((error: unknown) => {
        if (!isActive) return;
        setState({ key, error: String(error) });
        timer = setTimeout(() => setAttempt((count) => count + 1), RETRY_MS);
      });
    return () => {
      isActive = false;
      clearTimeout(timer);
      unsubscribe();
    };
  }, [key, market, minUsd, period, connections, isLoading, attempt]);

  return state?.key === key ? state : {};
}
