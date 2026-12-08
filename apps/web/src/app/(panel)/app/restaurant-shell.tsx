'use client';

import type { ReactNode } from 'react';
import { AppShell, BranchSwitcher, DemoBadge } from '../../../components/shell/app-shell';
import { BranchProvider, useBranches } from '../../../components/shell/branch-context';
import { SessionProvider, useSession } from '../../../components/session/session-provider';
import { RESTAURANT_NAV } from '../../../lib/nav';

export function RestaurantShell({ children }: { children: ReactNode }) {
  return (
    <SessionProvider area="restaurant">
      <BranchProvider>
        <Chrome>{children}</Chrome>
      </BranchProvider>
    </SessionProvider>
  );
}

function Chrome({ children }: { children: ReactNode }) {
  const { me } = useSession();
  const { branches, selected, select } = useBranches();
  return (
    <AppShell
      nav={RESTAURANT_NAV}
      area="restaurant"
      contextLabel={me.tenant?.name ?? ''}
      contextBadge={me.tenant?.isDemo ? <DemoBadge /> : null}
      topbarStart={
        <BranchSwitcher
          branches={branches}
          selected={selected}
          onSelect={select}
          allowAll={branches.length > 1}
        />
      }
    >
      <div className="orb-page" key={selected}>
        {children}
      </div>
    </AppShell>
  );
}
