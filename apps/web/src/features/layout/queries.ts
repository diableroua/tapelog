import { queryOptions } from '@tanstack/react-query';
import { request, type Layout } from '../../api';
import { RETRY_MS } from './constants';

/** The saved layout, null when there is none. Never fresh, so the open page asks also when it came with the layout. */
export const layoutQuery = queryOptions({
  queryKey: ['layout'],
  queryFn: ({ signal }) => request<Layout | null>('layout', {}, 'GET', signal),
  retryDelay: RETRY_MS,
});
