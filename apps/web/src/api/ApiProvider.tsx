import { QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { createQueryClient } from './queryClient';

/** Provides the QueryClient and signs the user out locally when the session is lost (401). */
export function ApiProvider({ children }: { children: ReactNode }) {
  const { expireSession } = useAuth();
  const [queryClient] = useState(() => createQueryClient(expireSession));
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
