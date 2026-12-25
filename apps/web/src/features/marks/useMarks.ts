import { useState } from 'preact/hooks';
import { request, type Mark } from '../../api';
import { usePolling } from '../../hooks';

const REFRESH_MS = 10_000;

/** Marks of one market. Every change returns the new list, which replaces the polled one. */
export function useMarks(market: number) {
  const [changed, setChanged] = useState<{ market: number; version: number; marks: Mark[] }>();
  const [failure, setFailure] = useState<{ market: number; text: string }>();
  const own = changed?.market === market ? changed : undefined;
  const { data, error } = usePolling(
    () => request<Mark[]>('marks', { market }),
    REFRESH_MS,
    `${market}:${own?.version ?? 0}`,
  );

  const change = async (method: 'POST' | 'DELETE', params: Record<string, number>) => {
    try {
      const marks = await request<Mark[]>('marks', { market, ...params }, method);
      setFailure(undefined);
      setChanged((old) => ({ market, marks, version: (old?.version ?? 0) + 1 }));
    } catch (reason) {
      setFailure({ market, text: String(reason) });
    }
  };
  return {
    marks: data ?? own?.marks ?? [],
    error: (failure?.market === market ? failure.text : undefined) ?? error,
    add: (direction: Mark['direction']) => {
      void change('POST', { direction });
    },
    remove: (id: number) => {
      void change('DELETE', { id });
    },
  };
}
