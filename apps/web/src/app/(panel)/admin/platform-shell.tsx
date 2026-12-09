'use client';

import type { ReactNode } from 'react';
import { BRAND } from '@cosmospos/shared';
import { AppShell } from '../../../components/shell/app-shell';
import { SessionProvider } from '../../../components/session/session-provider';
import { PLATFORM_NAV } from '../../../lib/nav';

export function PlatformShell({ children }: { children: ReactNode }) {
  return (
    <SessionProvider area="platform">
      <AppShell
        nav={PLATFORM_NAV}
        area="platform"
        contextLabel={`${BRAND.company} · Platform yönetimi`}
      >
        <div className="orb-page">{children}</div>
      </AppShell>
    </SessionProvider>
  );
}
