import { QueryClient, environmentManager, notifyManager } from '@tanstack/react-query';

// Before the screen is drawn. By itself React Query tells of new data in a later task, after the state that a component
// changed with it was drawn alone: for a frame, a window just resized went back to its old size.
notifyManager.setScheduler((callback) => queueMicrotask(callback));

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
