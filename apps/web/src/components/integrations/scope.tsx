'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useBranches } from '../shell/branch-context';
import { useSession } from '../session/session-provider';

/**
 * Whose integrations the screens below manage. A restaurant manages its own (`base` '');
 * the platform administrator manages a restaurant's from the platform panel, through
 * `/platform/tenants/:id/...` endpoints that mirror the restaurant's own.
 */
export interface IntegrationScope {
  /** API path prefix put before every integration endpoint. */
  base: string;
  branches: { id: string; name: string }[];
  /** Branch the list is narrowed to, if any. */
  branchId?: string;
  can: (permission: string) => boolean;
  hasModule: (key: string) => boolean;
  /** True on the platform panel. */
  platform: boolean;
}

const Ctx = createContext<IntegrationScope | null>(null);

export function IntegrationScopeProvider({
  value,
  children,
}: {
  value: IntegrationScope;
  children: ReactNode;
}) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** The restaurant's own scope: its session permissions and the branch picker. */
export function TenantIntegrationScope({ children }: { children: ReactNode }) {
  const { can, hasModule } = useSession();
  const { branches, selected } = useBranches();
  const value = useMemo<IntegrationScope>(
    () => ({
      base: '',
      branches,
      branchId: selected === 'all' ? undefined : selected,
      can: (p) => can(p),
      hasModule,
      platform: false,
    }),
    [branches, selected, can, hasModule],
  );
  return <IntegrationScopeProvider value={value}>{children}</IntegrationScopeProvider>;
}

export function useIntegrationScope(): IntegrationScope {
  const scope = useContext(Ctx);
  if (!scope) throw new Error('useIntegrationScope needs an IntegrationScopeProvider');
  return scope;
}

/** API prefix for shared pieces also used outside integrations (restaurant's own: ''). */
export function useIntegrationBase(): string {
  return useContext(Ctx)?.base ?? '';
}
