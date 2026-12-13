'use client';

import { ConciergeBell, ReceiptText } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { GuestCallView, WaiterCallReason } from '@cosmospos/types';
import { apiBaseUrl } from '../../lib/api';
import { useToast } from '../ui/overlay';
import { guestKey } from './cart';

export type GuestCallReason = Exclude<WaiterCallReason, 'other'>;

/** What the guest sees for each request: before, while waiting, once a waiter took it. */
export const CALL_COPY: Record<
  GuestCallReason,
  { idle: string; open: string; ack: string; sent: string }
> = {
  waiter: {
    idle: 'Garson Çağır',
    open: 'Garson çağrıldı',
    ack: 'Garson geliyor',
    sent: 'Garsona haber verildi.',
  },
  bill: {
    idle: 'Hesap fişini getirin',
    open: 'Hesap fişi istendi',
    ack: 'Hesap fişi geliyor',
    sent: 'Hesap fişi isteğiniz iletildi.',
  },
  pay_card: {
    idle: 'Masada Kartla Öde',
    open: 'POS cihazı istendi',
    ack: 'Garson POS cihazıyla geliyor',
    sent: 'Garson POS cihazıyla masanıza gelecek.',
  },
  pay_cash: {
    idle: 'Nakit Öde',
    open: 'Nakit ödeme bildirildi',
    ack: 'Garson geliyor',
    sent: 'Garson nakit ödeme için masanıza gelecek.',
  },
};

/** Open requests of the table (one per reason) and a way to send a new one. */
export function useTableCalls(token: string) {
  const toast = useToast();
  const [calls, setCalls] = useState<GuestCallView[]>([]);
  const [busy, setBusy] = useState<GuestCallReason | null>(null);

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

  const call = useCallback(
    async (reason: GuestCallReason): Promise<boolean> => {
      const base = apiBaseUrl();
      if (!base) return false;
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
          return false;
        }
        toast.success(CALL_COPY[reason].sent);
        await load();
        return true;
      } catch {
        toast.error('Bağlantı kurulamadı. İnternetinizi kontrol edin.');
        return false;
      } finally {
        setBusy(null);
      }
    },
    [token, toast, load],
  );

  const status = (reason: GuestCallReason): string => {
    const open = calls.find((c) => c.reason === reason);
    if (!open) return CALL_COPY[reason].idle;
    return open.status === 'acknowledged' ? CALL_COPY[reason].ack : CALL_COPY[reason].open;
  };
  const isOpen = (reason: GuestCallReason) => calls.some((c) => c.reason === reason);

  return { calls, busy, call, status, isOpen };
}

export type TableCalls = ReturnType<typeof useTableCalls>;

/** The two table actions in the menu header: call a waiter, and the bill & payment step. */
export function TableActions({ calls, onBill }: { calls: TableCalls; onBill: () => void }) {
  const waiterOpen = calls.isOpen('waiter');
  const paying = calls.isOpen('pay_card') || calls.isOpen('pay_cash') || calls.isOpen('bill');
  return (
    <div className="mt-5 grid grid-cols-2 gap-2.5">
      <button
        type="button"
        disabled={waiterOpen || calls.busy !== null}
        onClick={() => void calls.call('waiter')}
        aria-live="polite"
        className={`group flex min-h-16 cursor-pointer items-center gap-3 rounded-2xl px-4 text-left transition disabled:cursor-default ${
          waiterOpen
            ? 'bg-[#d9a35b]/25 text-white ring-1 ring-[#d9a35b]/50'
            : 'bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/16'
        }`}
      >
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white/12">
          <ConciergeBell className="size-5" aria-hidden />
        </span>
        <span className="min-w-0">
          <span className="block text-[15px] font-semibold leading-tight">
            {calls.busy === 'waiter' ? 'Gönderiliyor…' : calls.status('waiter')}
          </span>
          <span className="block text-xs text-white/60">
            {waiterOpen ? 'İsteğiniz iletildi' : 'Masanıza gelsin'}
          </span>
        </span>
      </button>
      <button
        type="button"
        onClick={onBill}
        className={`flex min-h-16 cursor-pointer items-center gap-3 rounded-2xl px-4 text-left transition ${
          paying
            ? 'bg-[#d9a35b]/25 text-white ring-1 ring-[#d9a35b]/50'
            : 'bg-[#f4e3cc] text-[#24170f] hover:bg-[#f8ead6]'
        }`}
      >
        <span
          className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${
            paying ? 'bg-white/12' : 'bg-[#24170f]/8'
          }`}
        >
          <ReceiptText className="size-5" aria-hidden />
        </span>
        <span className="min-w-0">
          <span className="block text-[15px] font-semibold leading-tight">Hesap ve Ödeme</span>
          <span className={`block text-xs ${paying ? 'text-white/60' : 'text-[#24170f]/60'}`}>
            {paying ? 'İsteğiniz iletildi' : 'Kart, nakit veya online'}
          </span>
        </span>
      </button>
    </div>
  );
}
