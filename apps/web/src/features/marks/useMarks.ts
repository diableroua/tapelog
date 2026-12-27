import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { request, type Mark, type MarksView } from '../../api';
import { polling } from '../../hooks';

const REFRESH_MS = 10_000;

const keyOf = (market: number) => ['marks', market];

interface Change {
  market: number;
  method: 'POST' | 'DELETE';
  params: Record<string, number>;
}

/** Marks of one market with their statistics. Every change returns the new view, which replaces the polled one. */
export function useMarks(market: number) {
  const client = useQueryClient();
  const { data, failureReason } = useQuery({
    queryKey: keyOf(market),
    queryFn: ({ signal }) => request<MarksView>('marks', { market }, 'GET', signal),
    ...polling<MarksView>(() => REFRESH_MS),
  });
  const changing = useMutation({
    mutationFn: (change: Change) =>
      request<MarksView>('marks', { market: change.market, ...change.params }, change.method),
    onSuccess: async (view, change) => {
      // A view asked for before the change would put back the old marks.
      await client.cancelQueries({ queryKey: keyOf(change.market) });
      client.setQueryData(keyOf(change.market), view);
    },
  });
  const failure = changing.variables?.market === market ? changing.error : null;
  return {
    /** Undefined until the first answer. */
    view: data,
    error: failure ? String(failure) : failureReason?.message,
    add: (direction: Mark['direction']) =>
      changing.mutate({ market, method: 'POST', params: { direction } }),
    remove: (id: number) => changing.mutate({ market, method: 'DELETE', params: { id } }),
  };
}
