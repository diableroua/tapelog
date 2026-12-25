import { queryOptions } from '@tanstack/react-query';
import { request, type Layout } from '../../api';
import { RETRY_MS } from './constants';

/** The saved layout, null when there is none. */
export const layoutQuery = queryOptions({
  queryKey: ['layout'],
  queryFn: ({ signal }) => request<Layout | null>('layout', {}, 'GET', signal),
  retryDelay: RETRY_MS,
});

/** The open page asks also when the layout came with it: see `layoutStateOf`. */
export const openLayoutQuery = queryOptions({ ...layoutQuery, refetchOnMount: 'always' });
