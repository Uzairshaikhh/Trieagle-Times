'use client';

import { setThemeUser } from '@trieagle/ui';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, onAuthChange, refreshSession, setAccessToken, ApiError } from './api-client';

export interface Me {
  id: string;
  email: string;
  displayName: string;
  roles: { key: string; name: string }[];
  permissions: string[];
  mfa: { enabled: boolean; verifiedThisSession: boolean; requiredByRole: boolean };
  mustChangePassword: boolean;
}

interface AuthState {
  me: Me | null;
  loading: boolean;
  reload: () => Promise<void>;
  logout: () => Promise<void>;
  can: (permission: string) => boolean;
  /** Privileged role without a 2FA-verified session: only enrolment is available. */
  needsMfa: boolean;
  /** Admin-issued temporary password still in use: only Account security is available. */
  needsPassword: boolean;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    try {
      setMe(await api<Me>('/auth/me'));
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setMe(null);
      else throw e;
    }
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      if (await refreshSession()) await reload().catch(() => setMe(null));
      if (alive) setLoading(false);
    })();
    const off = onAuthChange(() => undefined);
    return () => {
      alive = false;
      off();
    };
  }, [reload]);

  const logout = useCallback(async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    setAccessToken(null);
    setMe(null);
  }, []);

  // Each staff member's light/dark choice is remembered separately on this browser.
  useEffect(() => {
    if (!loading) setThemeUser(me?.id ?? null);
  }, [loading, me?.id]);
  const can = useCallback((p: string) => Boolean(me?.permissions.includes(p)), [me]);
  const needsMfa = Boolean(me && me.mfa.requiredByRole && !me.mfa.verifiedThisSession);
  const needsPassword = Boolean(me?.mustChangePassword);

  return <Ctx.Provider value={{ me, loading, reload, logout, can, needsMfa, needsPassword }}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth must be used inside <AuthProvider>');
  return v;
}
