'use client';

import { useRouter } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { MeResponse } from '@cosmospos/types';
import { api, ApiError, logout, onSessionChange, refreshSession } from '../../lib/auth-client';
import { Alert } from '../ui/alert';
import { Spinner } from '../ui/spinner';

interface SessionValue {
  me: MeResponse;
  permissions: ReadonlySet<string>;
  /** Permission check; with a branch id it also honours branch-scoped roles. */
  can: (permission: string, branchId?: string | null) => boolean;
  /** Plan modules of the business (null for platform admins). */
  modules: ReadonlySet<string> | null;
  /** Whether the business's plan includes a module (always true for platform admins). */
  hasModule: (key: string) => boolean;
  reload: () => Promise<void>;
  signOut: () => Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

/** Which app the provider guards: the panels, or a staff-only screen. */
export type SessionArea = 'platform' | 'restaurant' | 'waiter' | 'kitchen';

/** Everyone signs in on /login; the account's duty decides where it lands. */
const STAFF_HOME = { waiter: '/garson', kitchen: '/mutfak' } as const;
/** The same screens inside the management panel, for managers who open a staff URL. */
const PANEL_EQUIVALENT = { waiter: '/app/waiters', kitchen: '/app/kitchen' } as const;

export function useSession(): SessionValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside SessionProvider');
  return ctx;
}

/**
 * Restores the session from the refresh cookie and loads /auth/me. Sends the
 * user to /login when there is no session, and to the right panel when the
 * account belongs to the other one (platform vs. restaurant).
 */
export function SessionProvider({ area, children }: { area: SessionArea; children: ReactNode }) {
  const router = useRouter();
  const [me, setMe] = useState<MeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toLogin = useCallback(() => {
    if (area === 'waiter' || area === 'kitchen') {
      router.replace('/login');
      return;
    }
    router.replace(
      `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`,
    );
  }, [router, area]);

  const load = useCallback(async () => {
    try {
      const m = await api<MeResponse>('/auth/me');
      // A waiter or kitchen session only ever sees its own screen.
      if (m.portal !== 'management' && area !== m.portal) {
        router.replace(STAFF_HOME[m.portal]);
        return;
      }
      if ((area === 'waiter' || area === 'kitchen') && m.portal === 'management') {
        router.replace(m.isPlatformAdmin ? '/admin' : PANEL_EQUIVALENT[area]);
        return;
      }
      if (area === 'restaurant' && m.isPlatformAdmin) {
        router.replace('/admin');
        return;
      }
      if (area === 'platform' && !m.isPlatformAdmin) {
        router.replace('/app');
        return;
      }
      setMe(m);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) toLogin();
      else setError(err instanceof ApiError ? err.message : 'Sunucuya ulaşılamadı.');
    }
  }, [area, router, toLogin]);

  useEffect(() => {
    void (async () => {
      if (!(await refreshSession())) {
        toLogin();
        return;
      }
      await load();
    })();
  }, [load, toLogin]);

  // Another tab logging out (or a revoked session) ends this one too.
  useEffect(() => onSessionChange((ok) => !ok && toLogin()), [toLogin]);

  const value = useMemo<SessionValue | null>(() => {
    if (!me) return null;
    const permissions = new Set(me.permissions);
    const modules = me.plan ? new Set(me.plan.modules) : null;
    return {
      me,
      permissions,
      modules,
      hasModule: (key) => !modules || modules.has(key),
      // UX hint only: the API enforces every permission per branch.
      can: (permission, branchId) => {
        if (!permissions.has(permission)) return false;
        if (branchId === undefined || me.branchScope === 'all') return true;
        return branchId !== null && me.branchScope.includes(branchId);
      },
      reload: load,
      signOut: async () => {
        await logout();
        router.replace('/login');
      },
    };
  }, [me, load, router, area]);

  if (error) {
    return (
      <div className="mx-auto max-w-lg px-5 py-24">
        <Alert tone="danger" title="Oturum bilgileri yüklenemedi">
          {error}
        </Alert>
      </div>
    );
  }
  if (!value) {
    return (
      <div className="grid min-h-dvh place-items-center" role="status" aria-label="Yükleniyor">
        <Spinner className="size-6 text-primary" />
      </div>
    );
  }
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
