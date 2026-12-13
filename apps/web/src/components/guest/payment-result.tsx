'use client';

import { CircleCheck, CircleX, Clock, Lock } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { BankPaymentForm, GuestPaymentStatus } from '@cosmospos/types';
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

  if (data?.status === 'pending' && data.form) {
    return <BankRedirect data={data} form={data.form} />;
  }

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
          className="inline-flex h-12 items-center rounded-xl bg-primary px-6 font-semibold text-primary-foreground"
        >
          Menüye dön
        </Link>
      ) : null}
    </main>
  );
}

/**
 * Posts the signed order to the bank's own payment page. Sent automatically only right
 * after "Kartla öde" (?git=1, removed at once), so the back button does not loop.
 */
function BankRedirect({ data, form }: { data: GuestPaymentStatus; form: BankPaymentForm }) {
  const ref = useRef<HTMLFormElement>(null);
  const [sending, setSending] = useState(false);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get('git') !== '1') return;
    url.searchParams.delete('git');
    window.history.replaceState(null, '', url.pathname + url.search);
    setSending(true);
    ref.current?.submit();
  }, []);
  // Back from the bank page restores this page from cache: let the guest go again.
  useEffect(() => {
    const reset = (e: PageTransitionEvent) => e.persisted && setSending(false);
    window.addEventListener('pageshow', reset);
    return () => window.removeEventListener('pageshow', reset);
  }, []);
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-5 bg-background px-6 text-center">
      <Lock className="size-12 text-primary" aria-hidden />
      <div className="space-y-1">
        <h1 className="text-xl font-semibold">Bankanın ödeme sayfası</h1>
        <p className="text-sm text-muted">
          {data.restaurant} · Adisyon #{data.checkNumber} ·{' '}
          <span className="font-medium text-foreground tabular-nums">
            {formatMoney(data.amountMinor, data.currency)}
          </span>
        </p>
        <p className="text-sm text-muted">Kart bilginizi bankanın güvenli sayfasında girersiniz.</p>
      </div>
      <form ref={ref} method="post" action={form.action} onSubmit={() => setSending(true)}>
        {Object.entries(form.fields).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <button
          type="submit"
          disabled={sending}
          className="inline-flex h-12 cursor-pointer items-center gap-2 rounded-xl bg-primary px-6 font-semibold text-primary-foreground disabled:cursor-wait disabled:opacity-70"
        >
          {sending ? <Spinner className="size-4" /> : null}
          {sending ? 'Yönlendiriliyor…' : 'Ödeme sayfasına git'}
        </button>
      </form>
      {data.sandbox ? (
        <p className="rounded-xl bg-warning/15 px-3 py-2 text-xs">
          Deneme ortamı: gerçek bir tahsilat yapılmaz.
        </p>
      ) : null}
    </main>
  );
}
