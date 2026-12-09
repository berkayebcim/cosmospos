'use client';

import { Bell, CheckCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { NotificationView, Paginated } from '@cosmospos/types';
import { api } from '../../lib/auth-client';
import { cn } from '../../lib/cn';
import { formatRelative } from '../../lib/format';
import { Spinner } from '../ui/spinner';

type List = Paginated<NotificationView> & { unread: number };

/** In-app notifications addressed to the signed-in user. Polls while the tab is visible. */
export function NotificationBell() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<List | null>(null);
  const [failed, setFailed] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      setList(await api<List>('/notifications?pageSize=8'));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 60_000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const openItem = async (n: NotificationView) => {
    if (!n.readAt) {
      await api(`/notifications/${n.id}/read`, { method: 'POST' }).catch(() => undefined);
      void load();
    }
    const href =
      typeof n.data.href === 'string' &&
      n.data.href.startsWith('/') &&
      !n.data.href.startsWith('//')
        ? n.data.href
        : null;
    setOpen(false);
    if (href) router.push(href);
  };

  const readAll = async () => {
    await api('/notifications/read-all', { method: 'POST' }).catch(() => undefined);
    void load();
  };

  const unread = list?.unread ?? 0;
  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={unread ? `Bildirimler, ${unread} okunmamış` : 'Bildirimler'}
        onClick={() => {
          setOpen((v) => !v);
          if (!open) void load();
        }}
        className="relative inline-grid size-10 cursor-pointer place-items-center rounded-lg text-muted transition hover:bg-surface-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        <Bell className="size-[18px]" aria-hidden />
        {unread ? (
          <span className="absolute right-1.5 top-1.5 grid min-w-4 place-items-center rounded-full bg-danger px-1 text-[10px] font-semibold leading-4 text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        ) : null}
      </button>
      {open ? (
        <div
          role="dialog"
          aria-label="Bildirimler"
          className="orb-pop absolute right-0 z-40 mt-2 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-border bg-surface shadow-[0_12px_32px_rgb(0_0_0/0.14)]"
        >
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <p className="text-sm font-semibold">Bildirimler</p>
            {unread ? (
              <button
                type="button"
                onClick={readAll}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-primary/10"
              >
                <CheckCheck className="size-3.5" aria-hidden /> Tümünü okundu say
              </button>
            ) : null}
          </div>
          {!list && !failed ? (
            <div className="grid place-items-center py-10">
              <Spinner className="size-5 text-primary" />
            </div>
          ) : failed ? (
            <p className="px-4 py-8 text-center text-sm text-muted">Bildirimler yüklenemedi.</p>
          ) : list!.items.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <Bell className="mx-auto size-6 text-muted/60" aria-hidden />
              <p className="mt-2 text-sm font-medium">Yeni bildirim yok</p>
              <p className="mt-0.5 text-xs text-muted">Onay bekleyen işlemler burada görünür.</p>
            </div>
          ) : (
            <ul className="max-h-96 divide-y divide-border overflow-y-auto">
              {list!.items.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => void openItem(n)}
                    className={cn(
                      'flex w-full cursor-pointer gap-3 px-4 py-3 text-left transition hover:bg-surface-muted focus-visible:bg-surface-muted focus-visible:outline-none',
                      !n.readAt && 'bg-primary/[0.04]',
                    )}
                  >
                    <span
                      className={cn(
                        'mt-1.5 size-2 shrink-0 rounded-full',
                        n.readAt ? 'bg-transparent' : 'bg-primary',
                      )}
                      aria-hidden
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-foreground">{n.title}</span>
                      {n.body ? (
                        <span className="mt-0.5 line-clamp-2 block text-xs text-muted">
                          {n.body}
                        </span>
                      ) : null}
                      <span className="mt-1 block text-[11px] text-muted">
                        {formatRelative(n.createdAt)}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
