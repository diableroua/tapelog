import { QueryClient, environmentManager } from '@tanstack/react-query';

/**
 * Answers of the service, shared by everything that asks for them. In the browser a request that fails is tried again
 * until it succeeds: until then `failureReason` tells what went wrong, and the last data stays. Each query says how
 * long to wait in between. The server tries once, as the browser asks again anyway.
 */
export const createQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        retry: !environmentManager.isServer(),
        // The service is on this computer: it answers without a network too.
        networkMode: 'always',
        refetchOnReconnect: false,
        refetchOnWindowFocus: false,
      },
      mutations: { networkMode: 'always' },
    },
  });
