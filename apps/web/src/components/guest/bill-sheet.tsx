'use client';

import { Banknote, Check, CreditCard, Loader2, ReceiptText, Smartphone } from 'lucide-react';
import type { ReactNode } from 'react';
import type { GuestPaymentOptions } from '@cosmospos/types';
import { formatMoney } from '../../lib/money';
import { type GuestCallReason, type TableCalls } from './call-buttons';
import { Sheet } from './sheet';

/**
 * The payment step of the QR menu: how the guest wants to settle the bill.
 * Paying at the table (card terminal or cash) reaches the waiter as a request;
 * online payment opens the provider's page and is offered only when the
 * restaurant has an active iyzico or PayTR account.
 */
export function BillSheet({
  tableLabel,
  currency,
  payment,
  calls,
  onPayOnline,
  onClose,
}: {
  tableLabel: string;
  currency: string;
  /** null while loading */
  payment: GuestPaymentOptions | null;
  calls: TableCalls;
  onPayOnline: () => void;
  onClose: () => void;
}) {
  const checks = payment?.checks ?? [];
  const remaining = checks.reduce((s, c) => s + c.remainingMinor, 0);
  const mine = checks.reduce((s, c) => s + c.mineMinor, 0);
  const money = (v: number) => formatMoney(v, checks[0]?.currency ?? currency);
  const onlineReady = Boolean(payment?.enabled) && checks.length > 0;
  const onlineHint = !payment
    ? 'Kontrol ediliyor…'
    : !payment.enabled
      ? 'Bu restoran henüz online ödeme almıyor.'
      : checks.length === 0
        ? 'Ödenecek açık hesap yok.'
        : 'Telefonunuzdan, güvenli ödeme sayfasında kartla.';

  return (
    <Sheet labelledBy="bill-title" onClose={onClose}>
      <div className="px-5 pb-6 pt-6">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--guest-brass-text)]">
          {tableLabel}
        </p>
        <h2 id="bill-title" className="guest-display mt-1 pr-10 text-[28px] font-semibold">
          Hesap ve Ödeme
        </h2>

        <div className="mt-4 rounded-2xl border border-border bg-surface-muted/60 p-4">
          {!payment ? (
            <div className="flex items-center gap-2 text-sm text-muted">
              <Loader2 className="size-4 animate-spin" aria-hidden /> Hesabınız yükleniyor…
            </div>
          ) : checks.length === 0 ? (
            <p className="text-sm text-muted">
              Henüz açık bir hesabınız görünmüyor. Sipariş verdikten sonra hesabınızı buradan
              ödeyebilirsiniz.
            </p>
          ) : (
            <dl className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-sm text-muted">Masanın kalan hesabı</dt>
                <dd className="guest-display text-2xl font-semibold tabular-nums">
                  {money(remaining)}
                </dd>
              </div>
              {mine > 0 && mine < remaining ? (
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <dt className="text-muted">Sizin siparişleriniz</dt>
                  <dd className="font-medium tabular-nums">{money(mine)}</dd>
                </div>
              ) : null}
              <p className="pt-1 text-xs text-muted">Fiyatlara KDV dahildir.</p>
            </dl>
          )}
        </div>

        <h3 className="mt-6 text-sm font-semibold text-muted">Nasıl ödemek istersiniz?</h3>
        <div className="mt-3 space-y-2.5">
          <Option
            icon={<Smartphone className="size-5" aria-hidden />}
            title="Online Öde"
            hint={onlineHint}
            disabled={!onlineReady}
            onClick={onPayOnline}
            badge={payment?.sandbox ? 'Test modu' : null}
          />
          <CallOption
            reason="pay_card"
            icon={<CreditCard className="size-5" aria-hidden />}
            hint="Garson POS cihazıyla masanıza gelir."
            calls={calls}
          />
          <CallOption
            reason="pay_cash"
            icon={<Banknote className="size-5" aria-hidden />}
            hint="Garson ödemenizi masada nakit olarak alır."
            calls={calls}
          />
        </div>

        <div className="mt-5 flex items-center justify-between gap-3 border-t border-border pt-4">
          <span className="flex items-center gap-2 text-sm text-muted">
            <ReceiptText className="size-4" aria-hidden />
            Önce hesap fişini görmek ister misiniz?
          </span>
          <button
            type="button"
            disabled={calls.isOpen('bill') || calls.busy !== null}
            onClick={() => void calls.call('bill')}
            className="shrink-0 cursor-pointer rounded-full border border-border px-4 py-2 text-sm font-semibold transition hover:bg-surface-muted disabled:cursor-default disabled:opacity-70"
          >
            {calls.busy === 'bill'
              ? 'Gönderiliyor…'
              : calls.isOpen('bill')
                ? calls.status('bill')
                : 'Fişi getirin'}
          </button>
        </div>
      </div>
    </Sheet>
  );
}

function CallOption({
  reason,
  icon,
  hint,
  calls,
}: {
  reason: GuestCallReason;
  icon: ReactNode;
  hint: string;
  calls: TableCalls;
}) {
  const open = calls.isOpen(reason);
  return (
    <Option
      icon={icon}
      title={calls.busy === reason ? 'Gönderiliyor…' : calls.status(reason)}
      hint={open ? 'İsteğiniz garsona iletildi.' : hint}
      done={open}
      disabled={open || calls.busy !== null}
      onClick={() => void calls.call(reason)}
    />
  );
}

function Option({
  icon,
  title,
  hint,
  disabled,
  done = false,
  badge = null,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  hint: string;
  disabled: boolean;
  done?: boolean;
  badge?: string | null;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-live="polite"
      className={`flex w-full cursor-pointer items-center gap-3.5 rounded-2xl border p-4 text-left transition disabled:cursor-default ${
        done
          ? 'border-success/40 bg-success/8'
          : disabled
            ? 'border-border bg-surface opacity-60'
            : 'border-border bg-surface shadow-[var(--orb-shadow-sm)] hover:border-primary/50 hover:shadow-[var(--orb-shadow-md)] active:scale-[0.99]'
      }`}
    >
      <span
        className={`flex size-11 shrink-0 items-center justify-center rounded-xl ${
          done ? 'bg-success/15 text-success' : 'bg-primary/10 text-primary-text'
        }`}
      >
        {done ? <Check className="size-5" aria-hidden /> : icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 font-semibold">
          {title}
          {badge ? (
            <span className="rounded-full bg-warning/20 px-2 py-0.5 text-[11px] font-semibold text-warning">
              {badge}
            </span>
          ) : null}
        </span>
        <span className="mt-0.5 block text-sm text-muted">{hint}</span>
      </span>
    </button>
  );
}
