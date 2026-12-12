'use client';

import { CircleCheck, CircleX, Clock } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type { GuestPaymentStatus } from '@cosmospos/types';
import { apiBaseUrl } from '../../lib/api';
import { formatMoney } from '../../lib/money';
import { Spinner } from '../ui/spinner';
import { PAY_RETURN_KEY } from './pay-sheet';

/** Outcome of an online payment, always as the API (never the browser) reports it. */
export function PaymentResult({ id }: { id: string }) {
  const [data, setData] = useState<GuestPaymentStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [back, setBack] = useState<string | null>(null);

  const load = useCallback(async () => {
    const base = apiBaseUrl();
    if (!base) return setError('Ödeme servisine ulaşılamıyor.');
    try {
      const res = await fetch(`${base}/public/payments/${encodeURIComponent(id)}`, {
        cache: 'no-store',
      });
      if (res.ok) {
        setData((await res.json()) as GuestPaymentStatus);
        setError(null);
      } else if (res.status === 404 || res.status === 400) {
        setError('Bu ödeme bulunamadı.');
      }
    } catch {
      setError('Bağlantı kurulamadı; yeniden deneniyor.');
    }
  }, [id]);

  useEffect(() => {
    const saved = localStorage.getItem(PAY_RETURN_KEY);
    if (saved && /^\/q\/[A-Za-z0-9_%-]+$/.test(saved)) setBack(saved);
    void load();
  }, [load]);

  const pending = !data || data.status === 'pending';
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => void load(), 4000);
    return () => clearInterval(timer);
  }, [pending, load]);

  if (data?.status === 'pending' && data.frameUrl) {
    return (
      <main className="mx-auto min-h-dvh max-w-2xl bg-background p-4">
        <h1 className="text-lg font-semibold">{data.restaurant}</h1>
        <p className="text-sm text-muted">
          Adisyon #{data.checkNumber} · {formatMoney(data.amountMinor, data.currency)}
        </p>
        <iframe
          src={data.frameUrl}
          title="PayTR güvenli ödeme"
          allow="payment"
          className="mt-4 h-[calc(100dvh-8rem)] min-h-[640px] w-full rounded-2xl border border-border bg-white"
        />
      </main>
    );
  }

  const paid =
    data?.status === 'succeeded' ||
    data?.status === 'partially_refunded' ||
    data?.status === 'refunded';
  const failed = data?.status === 'failed' || data?.status === 'cancelled';
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-5 bg-background px-6 text-center">
      <div aria-live="polite" className="flex flex-col items-center gap-3">
        {paid ? (
          <CircleCheck className="size-16 text-success" aria-hidden />
        ) : failed ? (
          <CircleX className="size-16 text-danger" aria-hidden />
        ) : data ? (
          <Clock className="size-16 text-warning" aria-hidden />
        ) : error ? (
          <CircleX className="size-16 text-muted" aria-hidden />
        ) : (
          <Spinner label="Ödeme sonucu alınıyor" className="size-10 text-primary" />
        )}
        <h1 className="text-xl font-semibold">
          {data?.status === 'refunded'
            ? 'Ödeme iade edildi'
            : paid
              ? 'Ödemeniz alındı'
              : failed
                ? 'Ödeme tamamlanmadı'
                : data
                  ? 'Ödeme onayı bekleniyor'
                  : (error ?? 'Ödeme sonucu alınıyor')}
        </h1>
        {data ? (
          <p className="text-sm text-muted">
            {data.restaurant} · Adisyon #{data.checkNumber} ·{' '}
            <span className="font-medium text-foreground tabular-nums">
              {formatMoney(data.amountMinor, data.currency)}
            </span>
          </p>
        ) : null}
        <p className="max-w-sm text-sm text-muted">
          {paid
            ? 'Adisyonunuza işlendi; kasada ayrıca bir şey yapmanız gerekmez.'
            : failed
              ? 'Adisyonunuza işlenmedi. Yeniden deneyebilir ya da kasada ödeyebilirsiniz. Kartınızdan tutar çekildiyse lütfen personele söyleyin.'
              : data
                ? 'Bu sayfa kendiliğinden güncellenir. Sonuç gelene kadar yeniden ödemeyin.'
                : null}
        </p>
        {data?.sandbox ? (
          <p className="rounded-xl bg-warning/15 px-3 py-2 text-xs">
            Deneme ortamı: gerçek bir tahsilat yapılmadı.
          </p>
        ) : null}
      </div>
      {back ? (
        <Link
          href={back}
          className="inline-flex h-12 items-center rounded-full bg-primary px-6 font-semibold text-primary-foreground"
        >
          Menüye dön
        </Link>
      ) : null}
    </main>
  );
}
