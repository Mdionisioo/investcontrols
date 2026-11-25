import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      gcTime: 24 * 60 * 60 * 1000,
      retry: (count, err) => count < 2 && !/acesso negado|permission/i.test(String((err as Error)?.message)),
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
      networkMode: 'offlineFirst',
    },
    mutations: {
      // operações feitas sem conexão ficam pausadas e são enviadas quando a conexão volta
      networkMode: 'online',
      retry: 1,
    },
  },
});
