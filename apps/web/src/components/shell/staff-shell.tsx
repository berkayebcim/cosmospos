'use client';

import { ChefHat, HandPlatter, LogOut } from 'lucide-react';
import type { ReactNode } from 'react';
import { Logo } from '../brand/logo';
import { SessionProvider, useSession } from '../session/session-provider';
import { Avatar } from '../ui/layout';
import { BranchSwitcher, DemoBadge } from './app-shell';
import { BranchProvider, useBranches } from './branch-context';
import { NotificationBell } from './notification-bell';
import { ThemeToggle } from './theme-toggle';

const STAFF = {
  waiter: { label: 'Garson', icon: HandPlatter },
  kitchen: { label: 'Mutfak', icon: ChefHat },
} as const;

/**
 * Screen for a waiter or kitchen login: no panel menu, only its own section.
 * The API limits these sessions to the same permissions (see PORTAL_PERMISSIONS).
 */
export function StaffShell({
  area,
  children,
}: {
  area: 'waiter' | 'kitchen';
  children: ReactNode;
}) {
  return (
    <SessionProvider area={area}>
      <BranchProvider>
        <Chrome area={area}>{children}</Chrome>
      </BranchProvider>
    </SessionProvider>
  );
}

function Chrome({ area, children }: { area: 'waiter' | 'kitchen'; children: ReactNode }) {
  const { me, signOut } = useSession();
  const { branches, selected, select } = useBranches();
  const { label, icon: Icon } = STAFF[area];
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 border-b border-border bg-background/85 backdrop-blur-md print:hidden">
        <div className="flex h-16 items-center gap-2 px-3 sm:gap-3 sm:px-6">
          {/* On a phone the role pill names the screen; the wordmark needs the room. */}
          <span className="hidden sm:block">
            <Logo size="sm" />
          </span>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-primary/12 px-3 py-1 text-sm font-semibold text-primary">
            <Icon className="size-4" aria-hidden />
            {label}
          </span>
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <p className="hidden truncate text-sm font-medium text-muted md:block">
              {me.tenant?.name}
            </p>
            {me.tenant?.isDemo ? (
              <span className="hidden sm:inline-flex">
                <DemoBadge />
              </span>
            ) : null}
            <BranchSwitcher
              branches={branches}
              selected={selected}
              onSelect={select}
              allowAll={false}
            />
          </div>
          <ThemeToggle />
          <NotificationBell />
          <span className="hidden items-center gap-2 sm:flex">
            <Avatar name={me.user.fullName} className="size-8" />
            <span className="max-w-36 truncate text-sm font-medium">{me.user.fullName}</span>
          </span>
          <button
            type="button"
            onClick={() => void signOut()}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-border px-3 text-sm font-medium transition hover:bg-surface-muted"
          >
            <LogOut className="size-4" aria-hidden />
            <span className="hidden sm:inline">Çıkış</span>
          </button>
        </div>
      </header>
      <main id="main" className="mx-auto w-full max-w-7xl px-4 pb-16 pt-6 sm:px-6">
        <div className="orb-page" key={selected}>
          {children}
        </div>
      </main>
    </div>
  );
}
