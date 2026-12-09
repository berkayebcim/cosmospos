'use client';

import { ConciergeBell, Receipt } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { GuestCallView, WaiterCallReason } from '@cosmospos/types';
import { apiBaseUrl } from '../../lib/api';
import { useToast } from '../ui/overlay';
import { guestKey } from './cart';

const LABELS: Record<'waiter' | 'bill', { idle: string; open: string; ack: string }> = {
  waiter: { idle: 'Garson çağır', open: 'Garson çağrıldı', ack: 'Garson geliyor' },
  bill: { idle: 'Hesap iste', open: 'Hesap istendi', ack: 'Hesap geliyor' },
};

/** "Call waiter" and "ask for the bill" for the table; one open call per reason. */
export function CallButtons({ token }: { token: string }) {
  const toast = useToast();
  const [calls, setCalls] = useState<GuestCallView[]>([]);
  const [busy, setBusy] = useState<WaiterCallReason | null>(null);

  const load = useCallback(async () => {
    const base = apiBaseUrl();
    if (!base) return;
    try {
      const res = await fetch(`${base}/public/qr/${encodeURIComponent(token)}/calls`, {
        cache: 'no-store',
      });
      if (res.ok) setCalls((await res.json()) as GuestCallView[]);
    } catch {
      // Offline: keep the last known state.
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);
  const pending = calls.length > 0;
  useEffect(() => {
    if (!pending) return;
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 15_000);
    return () => clearInterval(id);
  }, [pending, load]);

  const call = async (reason: 'waiter' | 'bill') => {
    const base = apiBaseUrl();
    if (!base) return;
    setBusy(reason);
    try {
      const res = await fetch(`${base}/public/qr/${encodeURIComponent(token)}/calls`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ guestKey: guestKey(), reason }),
      });
      if (!res.ok) {
        toast.error(
          res.status === 429
            ? 'Çok sık denediniz; lütfen biraz bekleyin.'
            : 'İstek iletilemedi. Lütfen tekrar deneyin.',
        );
        return;
      }
      toast.success(reason === 'bill' ? 'Hesap isteğiniz iletildi.' : 'Garsona haber verildi.');
      await load();
    } catch {
      toast.error('Bağlantı kurulamadı. İnternetinizi kontrol edin.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="mt-4 grid grid-cols-2 gap-2">
      {(['waiter', 'bill'] as const).map((reason) => {
        const open = calls.find((c) => c.reason === reason);
        const Icon = reason === 'bill' ? Receipt : ConciergeBell;
        const text = open
          ? open.status === 'acknowledged'
            ? LABELS[reason].ack
            : LABELS[reason].open
          : LABELS[reason].idle;
        return (
          <button
            key={reason}
            type="button"
            disabled={Boolean(open) || busy !== null}
            onClick={() => void call(reason)}
            aria-live="polite"
            className={`inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold transition disabled:cursor-default ${
              open ? 'bg-primary/25 text-white' : 'bg-white/12 text-white hover:bg-white/20'
            }`}
          >
            <Icon className="size-4" aria-hidden />
            {busy === reason ? 'Gönderiliyor…' : text}
          </button>
        );
      })}
    </div>
  );
}
