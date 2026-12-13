'use client';

import { CreditCard, Lock } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { GuestPaymentOptions, GuestPaymentStarted } from '@cosmospos/types';
import { apiBaseUrl } from '../../lib/api';
import { formatMoney, inputToMinor } from '../../lib/money';
import { PAYMENT_PROVIDER_NAMES } from '../../lib/payment-providers';
import { FormField, Input } from '../ui/form';
import { guestKey } from './cart';
import { Sheet } from './sheet';

/** Where the payment result page sends the guest back to. */
export const PAY_RETURN_KEY = 'cosmospos:pay-return';

export async function fetchPaymentOptions(token: string): Promise<GuestPaymentOptions | null> {
  const base = apiBaseUrl();
  if (!base) return null;
  try {
    const res = await fetch(
      `${base}/public/qr/${encodeURIComponent(token)}/payments?guestKey=${encodeURIComponent(guestKey())}`,
      { cache: 'no-store' },
    );
    return res.ok ? ((await res.json()) as GuestPaymentOptions) : null;
  } catch {
    return null;
  }
}

type Choice = 'mine' | 'all' | 'other';

/** A guest pays part or all of their table's check by card, on the provider's own page. */
export function PaySheet({
  token,
  options,
  onClose,
}: {
  token: string;
  options: GuestPaymentOptions;
  onClose: () => void;
}) {
  const [checkId, setCheckId] = useState(options.checks[0]!.id);
  const check = options.checks.find((c) => c.id === checkId) ?? options.checks[0]!;
  const money = (v: number) => formatMoney(v, check.currency);
  const sharesTable = check.mineMinor > 0 && check.mineMinor < check.remainingMinor;
  const [choice, setChoice] = useState<Choice>(sharesTable ? 'mine' : 'all');
  const [other, setOther] = useState('');
  const [buyer, setBuyer] = useState({ name: '', email: '', phone: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Reused when a send is retried, so the same payment page opens instead of a second one.
  const key = useRef<string | null>(null);
  useEffect(() => {
    key.current = null;
  }, [checkId, choice, other, buyer]);

  const amount =
    choice === 'mine'
      ? check.mineMinor
      : choice === 'all'
        ? check.remainingMinor
        : (inputToMinor(other) ?? 0);

  async function submit() {
    const base = apiBaseUrl();
    if (!base) return;
    if (amount < 100 || amount > check.remainingMinor) {
      setErrors({
        amountMinor: `1 TL ile ${money(check.remainingMinor)} arasında bir tutar yazın.`,
      });
      return;
    }
    key.current ??= crypto.randomUUID();
    setBusy(true);
    setErrors({});
    setMessage(null);
    try {
      const res = await fetch(`${base}/public/qr/${encodeURIComponent(token)}/payments`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          idempotencyKey: key.current,
          guestKey: guestKey(),
          checkId: check.id,
          amountMinor: amount,
          buyer,
        }),
      });
      const body = (await res.json().catch(() => null)) as
        | (GuestPaymentStarted & {
            message?: unknown;
            details?: { path?: string; message?: string }[];
          })
        | null;
      if (!res.ok || !body) {
        key.current = null;
        const fields: Record<string, string> = {};
        for (const d of body?.details ?? []) {
          if (d.path && d.message) fields[d.path] ??= d.message;
        }
        setErrors(fields);
        if (Object.keys(fields).length === 0) {
          setMessage(
            res.status === 429
              ? 'Çok sık denendi. Lütfen bir dakika sonra tekrar deneyin.'
              : typeof body?.message === 'string'
                ? body.message
                : 'Ödeme başlatılamadı.',
          );
        }
        setBusy(false);
        return;
      }
      localStorage.setItem(PAY_RETURN_KEY, `/q/${encodeURIComponent(token)}`);
      // Stay busy: the page is leaving.
      // A bank form is posted from the result page (?git=1 sends the browser on once).
      window.location.assign(
        body.kind === 'redirect'
          ? body.url
          : `/odeme/${body.paymentId}${body.kind === 'form' ? '?git=1' : ''}`,
      );
    } catch {
      setMessage('Bağlantı kurulamadı. Tekrar deneyin; iki kez ödeme alınmaz.');
      setBusy(false);
    }
  }

  const choices: { value: Choice; label: string; amount: number | null }[] = [
    ...(sharesTable
      ? [{ value: 'mine' as const, label: 'Kendi siparişlerim', amount: check.mineMinor }]
      : []),
    { value: 'all', label: 'Adisyonun tamamı', amount: check.remainingMinor },
    { value: 'other', label: 'Başka bir tutar', amount: null },
  ];

  return (
    <Sheet
      labelledBy="pay-title"
      onClose={onClose}
      footer={
        <div className="space-y-2">
          {message ? (
            <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">
              {message}
            </p>
          ) : null}
          <button
            type="submit"
            form="pay-form"
            disabled={busy}
            className="flex h-12 w-full cursor-pointer items-center justify-between gap-2 rounded-xl bg-primary px-5 font-semibold text-primary-foreground transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <span className="inline-flex items-center gap-2">
              <CreditCard className="size-5" aria-hidden />
              {busy ? 'Ödeme sayfası açılıyor…' : 'Kartla öde'}
            </span>
            <span className="tabular-nums">{money(amount)}</span>
          </button>
          <p className="flex items-center justify-center gap-1.5 text-center text-xs text-muted">
            <Lock className="size-3.5 shrink-0" aria-hidden />
            Kart bilginizi{' '}
            {options.provider ? PAYMENT_PROVIDER_NAMES[options.provider] : 'ödeme kuruluşunun'}{' '}
            güvenli sayfasında girersiniz.
          </p>
        </div>
      }
    >
      <form
        id="pay-form"
        noValidate
        className="space-y-5 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) void submit();
        }}
      >
        <div>
          <h2 id="pay-title" className="guest-display pr-10 text-[26px] font-semibold">
            Kartla öde
          </h2>
          <p className="mt-1 text-sm text-muted">
            Adisyon #{check.checkNumber} · kalan {money(check.remainingMinor)}
          </p>
        </div>
        {options.sandbox ? (
          <p className="rounded-xl bg-warning/15 px-3 py-2 text-sm">
            Deneme ortamı: gerçek kart kullanmayın, ücret alınmaz.
          </p>
        ) : null}
        {options.checks.length > 1 ? (
          <div className="flex gap-2 overflow-x-auto" role="group" aria-label="Adisyon seçin">
            {options.checks.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={c.id === check.id}
                onClick={() => {
                  setCheckId(c.id);
                  setChoice('all');
                }}
                className={`min-h-11 shrink-0 cursor-pointer rounded-full px-4 text-sm font-medium ${
                  c.id === check.id
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-surface ring-1 ring-border'
                }`}
              >
                #{c.checkNumber} · {formatMoney(c.remainingMinor, c.currency)}
              </button>
            ))}
          </div>
        ) : null}
        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-medium">Ne kadar ödeyeceksiniz?</legend>
          {choices.map((c) => (
            <label
              key={c.value}
              className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-4 py-2 ${
                choice === c.value ? 'border-primary bg-primary/5' : 'border-border'
              }`}
            >
              <input
                type="radio"
                name="pay-choice"
                className="size-4 accent-primary"
                checked={choice === c.value}
                onChange={() => setChoice(c.value)}
              />
              <span className="flex-1">{c.label}</span>
              {c.amount !== null ? (
                <span className="font-semibold tabular-nums">{money(c.amount)}</span>
              ) : null}
            </label>
          ))}
          {choice === 'other' ? (
            <FormField label="Tutar (TL)" required error={errors.amountMinor}>
              <Input inputMode="decimal" value={other} onChange={(e) => setOther(e.target.value)} />
            </FormField>
          ) : errors.amountMinor ? (
            <p className="text-xs font-medium text-danger" role="alert">
              {errors.amountMinor}
            </p>
          ) : null}
        </fieldset>
        <div className="space-y-3">
          <FormField label="Ad soyad" required error={errors['buyer.name']}>
            <Input
              autoComplete="name"
              maxLength={60}
              value={buyer.name}
              onChange={(e) => setBuyer({ ...buyer, name: e.target.value })}
            />
          </FormField>
          <FormField label="E-posta" required error={errors['buyer.email']}>
            <Input
              type="email"
              autoComplete="email"
              value={buyer.email}
              onChange={(e) => setBuyer({ ...buyer, email: e.target.value })}
            />
          </FormField>
          <FormField label="Cep telefonu" required error={errors['buyer.phone']}>
            <Input
              type="tel"
              autoComplete="tel"
              value={buyer.phone}
              onChange={(e) => setBuyer({ ...buyer, phone: e.target.value })}
            />
          </FormField>
          <p className="text-xs text-muted">
            Bu bilgileri ödeme kuruluşu istiyor; yalnızca ona iletilir, CosmosPos’ta saklanmaz.
          </p>
        </div>
      </form>
    </Sheet>
  );
}
