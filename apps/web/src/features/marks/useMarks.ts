import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { request, type Mark } from '../../api';
import { polling } from '../../hooks';

const REFRESH_MS = 10_000;

const keyOf = (market: number) => ['marks', market];

interface Change {
  market: number;
  method: 'POST' | 'DELETE';
  params: Record<string, number>;
}

/** Marks of one market. Every change returns the new list, which replaces the polled one. */
export function useMarks(market: number) {
  const client = useQueryClient();
  const { data, failureReason } = useQuery({
    queryKey: keyOf(market),
    queryFn: ({ signal }) => request<Mark[]>('marks', { market }, 'GET', signal),
    ...polling<Mark[]>(() => REFRESH_MS),
  });
  const changing = useMutation({
    mutationFn: (change: Change) =>
      request<Mark[]>('marks', { market: change.market, ...change.params }, change.method),
    onSuccess: async (marks, change) => {
      // A list asked for before the change would put back the old marks.
      await client.cancelQueries({ queryKey: keyOf(change.market) });
      client.setQueryData(keyOf(change.market), marks);
    },
  });
  const failure = changing.variables?.market === market ? changing.error : null;
  return {
    marks: data ?? [],
    error: failure ? String(failure) : failureReason?.message,
    add: (direction: Mark['direction']) =>
      changing.mutate({ market, method: 'POST', params: { direction } }),
    remove: (id: number) => changing.mutate({ market, method: 'DELETE', params: { id } }),
  };
}
