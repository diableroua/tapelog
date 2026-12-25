import { queryOptions } from '@tanstack/react-query';
import { request, type Layout } from '../../api';
import { RETRY_MS } from './constants';

/**
 * The saved layout, null when there is none. The open page always asks, also when it came with the layout, as it stays
 * locked until then (`layoutStateOf`). By itself React Query would ask only for stale data, and judge that by the time
 * of the server and the clock of the browser: with that clock behind, the layout would be fresh, and locked for ever.
 */
export const layoutQuery = queryOptions({
  queryKey: ['layout'],
  queryFn: ({ signal }) => request<Layout | null>('layout', {}, 'GET', signal),
  retryDelay: RETRY_MS,
  refetchOnMount: 'always',
});
