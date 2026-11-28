import { userDtoSchema, type UserDto } from '@coursegen/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { z } from 'zod';
import { ApiError, apiFetch } from '../api/client';

interface AuthState {
  user: UserDto | null;
  loading: boolean;
  logout(): Promise<void>;
  /** Drops the signed-in user locally, after the API answered 401. */
  expireSession(): void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<{ user: UserDto | null; loading: boolean }>({
    user: null,
    loading: true,
  });

  useEffect(() => {
    let active = true;
    apiFetch('/api/me', userDtoSchema)
      .then((user) => active && setSession({ user, loading: false }))
      .catch((error: unknown) => {
        if (!(error instanceof ApiError && error.status === 401)) console.error(error);
        if (active) setSession({ user: null, loading: false });
      });
    return () => {
      active = false;
    };
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/auth/logout', z.undefined(), { method: 'POST' });
    } finally {
      setSession({ user: null, loading: false });
    }
  }, []);

  const expireSession = useCallback(() => setSession({ user: null, loading: false }), []);

  const value = useMemo(() => ({ ...session, logout, expireSession }), [session, logout, expireSession]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>');
  return value;
}
