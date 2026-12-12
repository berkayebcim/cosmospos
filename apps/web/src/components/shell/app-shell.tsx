'use client';

import { KeyRound, LogOut, Menu, Store, UserRound, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { isActive, NAV_GROUP_LABELS, visibleNav, type NavItem } from '../../lib/nav';
import { Logo } from '../brand/logo';
import { Signature } from '../brand/signature';
import { Badge } from '../ui/badge';
import { Avatar } from '../ui/layout';
import { DropdownMenu, IconButton } from '../ui/overlay';
import { useSession } from '../session/session-provider';
import { NotificationBell } from './notification-bell';
import { PlanBanner } from './plan-banner';
import { ThemeToggle } from './theme-toggle';

/**
 * Panel chrome shared by the platform and restaurant panels: sidebar
 * with Emerald active state, top bar with context, notifications and user menu.
 */
export function AppShell({
  nav,
  area,
  contextLabel,
  contextBadge,
  topbarStart,
  children,
}: {
  nav: NavItem[];
  area: 'platform' | 'restaurant';
  contextLabel: string;
  contextBadge?: ReactNode;
  topbarStart?: ReactNode;
  children: ReactNode;
}) {
  const { me, permissions, modules, signOut } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const items = visibleNav(nav, permissions, modules);
  const [mobileOpen, setMobileOpen] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);

  useEffect(() => setMobileOpen(false), [pathname]);
  useEffect(() => {
    const d = drawer.current;
    if (!d) return;
    if (mobileOpen && !d.open) d.showModal();
    if (!mobileOpen && d.open) d.close();
  }, [mobileOpen]);

  const sidebar = (
    <SidebarContent items={items} pathname={pathname} area={area} grouped={area === 'restaurant'} />
  );

  return (
    <div className="min-h-dvh lg:pl-64 print:pl-0">
      <a
        href="#main"
        className="sr-only z-50 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        İçeriğe geç
      </a>

      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col print:hidden! bg-[var(--orb-sidebar)] text-[var(--orb-sidebar-foreground)] border-r border-border lg:flex">
        {sidebar}
      </aside>

      <dialog
        ref={drawer}
        onClose={() => setMobileOpen(false)}
        onClick={(e) => e.target === e.currentTarget && setMobileOpen(false)}
        className="orb-drawer m-0 h-dvh max-h-dvh w-72 max-w-[85vw] bg-[var(--orb-sidebar)] p-0 text-[var(--orb-sidebar-foreground)] backdrop:bg-black/50"
        aria-label="Ana menü"
      >
        <div className="flex h-full flex-col">
          <div className="flex justify-end px-3 pt-3">
            <IconButton
              label="Menüyü kapat"
              onClick={() => setMobileOpen(false)}
              className="text-sidebar-foreground/70 hover:bg-sidebar-foreground/10 hover:text-sidebar-foreground"
            >
              <X className="size-5" aria-hidden />
            </IconButton>
          </div>
          {sidebar}
        </div>
      </dialog>

      <header className="sticky top-0 z-20 print:hidden border-b border-border bg-background/85 backdrop-blur-md">
        <div className="flex h-16 items-center gap-2 px-4 sm:px-6 lg:px-8">
          <IconButton label="Menüyü aç" onClick={() => setMobileOpen(true)} className="lg:hidden">
            <Menu className="size-5" aria-hidden />
          </IconButton>
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <p className="hidden truncate text-sm font-semibold text-foreground sm:block">
              {contextLabel}
            </p>
            {contextBadge}
            {topbarStart}
          </div>
          <div className="flex items-center gap-1">
            <ThemeToggle />
            <NotificationBell />
            <DropdownMenu
              label="Kullanıcı menüsü"
              trigger={
                <span className="flex items-center gap-2 rounded-lg p-1 pr-2 transition hover:bg-surface-muted">
                  <Avatar name={me.user.fullName} className="size-8" />
                  <span className="hidden max-w-36 truncate text-left text-sm font-medium md:block">
                    {me.user.fullName}
                  </span>
                </span>
              }
              items={[
                {
                  label: 'Hesabım',
                  icon: <UserRound className="size-4 text-muted" aria-hidden />,
                  onSelect: () => router.push('/account'),
                },
                {
                  label: 'Güvenlik ve oturumlar',
                  icon: <KeyRound className="size-4 text-muted" aria-hidden />,
                  onSelect: () => router.push('/account#security'),
                },
                'separator',
                {
                  label: 'Çıkış yap',
                  danger: true,
                  icon: <LogOut className="size-4" aria-hidden />,
                  onSelect: () => void signOut(),
                },
              ]}
            />
          </div>
        </div>
      </header>

      <main id="main" className="mx-auto w-full max-w-7xl px-4 pb-16 pt-6 sm:px-6 sm:pt-8 lg:px-8">
        {area === 'restaurant' ? <PlanBanner /> : null}
        {children}
      </main>
    </div>
  );
}

function SidebarContent({
  items,
  pathname,
  area,
  grouped,
}: {
  items: NavItem[];
  pathname: string;
  area: 'platform' | 'restaurant';
  grouped: boolean;
}) {
  const groups = grouped
    ? (Object.keys(NAV_GROUP_LABELS) as NavItem['group'][])
        .map((g) => ({
          key: g,
          label: NAV_GROUP_LABELS[g],
          items: items.filter((i) => i.group === g),
        }))
        .filter((g) => g.items.length)
    : [{ key: 'all', label: null, items }];
  return (
    <>
      <div className="flex h-16 shrink-0 items-center gap-2 px-5">
        <Link
          href={area === 'platform' ? '/admin' : '/app'}
          className="rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald"
        >
          <Logo size="sm" />
        </Link>
        {area === 'platform' ? (
          <span className="rounded-md bg-sidebar-foreground/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/70">
            Platform
          </span>
        ) : null}
      </div>
      <nav aria-label="Ana menü" className="flex-1 overflow-y-auto px-3 pb-4">
        {groups.map((g) => (
          <div key={g.key} className="mt-4 first:mt-2">
            {g.label ? (
              <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/60">
                {g.label}
              </p>
            ) : null}
            <ul className="space-y-0.5">
              {g.items.map((item) => {
                const active = isActive(pathname, item.href);
                const Icon = item.icon;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'group relative flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition duration-150 focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-emerald',
                        active
                          ? 'bg-primary/12 text-sidebar-foreground'
                          : 'text-sidebar-foreground/65 hover:bg-sidebar-foreground/[0.06] hover:text-sidebar-foreground',
                      )}
                    >
                      {active ? (
                        <span
                          className="absolute inset-y-2 left-0 w-[3px] rounded-r-full bg-emerald"
                          aria-hidden
                        />
                      ) : null}
                      <Icon
                        className={cn(
                          'size-[18px] shrink-0',
                          active
                            ? 'text-primary'
                            : 'text-sidebar-foreground/50 group-hover:text-sidebar-foreground/80',
                        )}
                        aria-hidden
                      />
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="border-t border-sidebar-foreground/10 px-5 py-4 [&_p]:text-sidebar-foreground/60 [&_span]:text-sidebar-foreground/75">
        <Signature />
      </div>
    </>
  );
}

/** Branch switcher for the restaurant top bar. */
export function BranchSwitcher({
  branches,
  selected,
  onSelect,
  allowAll,
}: {
  branches: { id: string; name: string; isActive: boolean }[];
  selected: string;
  onSelect: (id: string) => void;
  allowAll: boolean;
}) {
  if (branches.length === 0) return null;
  return (
    <label className="relative flex items-center">
      <span className="sr-only">Şube</span>
      <Store className="pointer-events-none absolute left-3 size-4 text-muted" aria-hidden />
      <select
        value={selected}
        onChange={(e) => onSelect(e.target.value)}
        className="h-9 max-w-48 cursor-pointer appearance-none truncate rounded-lg border border-border bg-surface pl-9 pr-8 text-sm font-medium text-foreground outline-none transition hover:bg-surface-muted focus:border-primary focus:ring-4 focus:ring-primary/15"
      >
        {allowAll ? <option value="all">Tüm şubeler</option> : null}
        {branches.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
            {b.isActive ? '' : ' (pasif)'}
          </option>
        ))}
      </select>
      <svg
        viewBox="0 0 20 20"
        className="pointer-events-none absolute right-2.5 size-4 text-muted"
        aria-hidden
        fill="currentColor"
      >
        <path
          d="M5.5 7.5 10 12l4.5-4.5"
          stroke="currentColor"
          strokeWidth="1.6"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </label>
  );
}

export function DemoBadge() {
  return (
    <Badge tone="warning" dot>
      Demo verisi
    </Badge>
  );
}
