'use client';

import { Clock, CreditCard, ShoppingBag } from 'lucide-react';
import type { GuestOrderView } from '@cosmospos/types';
import { ORDER_STATUS_LABELS } from '../../lib/menu-labels';
import { formatMoney } from '../../lib/money';
import type { CartLine } from './cart';
import { Sheet, Stepper } from './sheet';

export function CartSheet({
  lines,
  currency,
  totalMinor,
  note,
  onNote,
  onQuantity,
  onSubmit,
  submitting,
  error,
  canOrder,
  onClose,
  title = 'Sepetim',
  hint = 'Ödemeyi daha sonra masada veya kasada yapabilirsiniz.',
}: {
  title?: string;
  hint?: string | null;
  lines: CartLine[];
  currency: string;
  totalMinor: number;
  note: string;
  onNote: (v: string) => void;
  onQuantity: (key: string, q: number) => void;
  onSubmit: () => void;
  submitting: boolean;
  error: string | null;
  canOrder: boolean;
  onClose: () => void;
}) {
  return (
    <Sheet
      labelledBy="cart-title"
      onClose={onClose}
      footer={
        lines.length > 0 ? (
          <div className="space-y-2">
            {error ? (
              <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">
                {error}
              </p>
            ) : null}
            <button
              type="button"
              onClick={onSubmit}
              disabled={submitting || !canOrder}
              className="flex h-12 w-full cursor-pointer items-center justify-between gap-2 rounded-full bg-primary px-5 font-semibold text-primary-foreground transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span>{submitting ? 'Gönderiliyor…' : 'Siparişi gönder'}</span>
              <span className="tabular-nums">{formatMoney(totalMinor, currency)}</span>
            </button>
            {hint ? <p className="text-center text-xs text-muted">{hint}</p> : null}
          </div>
        ) : undefined
      }
    >
      <div className="p-5">
        <h2 id="cart-title" className="pr-10 text-xl font-semibold">
          {title}
        </h2>
        {lines.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-12 text-center text-muted">
            <ShoppingBag className="size-10 opacity-60" aria-hidden />
            <p className="text-sm">Sepetiniz boş. Menüden ürün ekleyin.</p>
          </div>
        ) : (
          <>
            <ul className="mt-4 divide-y divide-border">
              {lines.map((l) => (
                <li key={l.key} className="flex gap-3 py-4">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {l.name}
                      {l.variantName ? (
                        <span className="text-muted"> · {l.variantName}</span>
                      ) : null}
                    </p>
                    {l.modifierNames.length > 0 ? (
                      <p className="mt-0.5 text-sm text-muted">+ {l.modifierNames.join(', ')}</p>
                    ) : null}
                    {l.removedNames.length > 0 ? (
                      <p className="mt-0.5 text-sm text-danger">− {l.removedNames.join(', ')}</p>
                    ) : null}
                    {l.note ? <p className="mt-0.5 text-sm italic text-muted">“{l.note}”</p> : null}
                    <p className="mt-1 text-sm font-semibold tabular-nums">
                      {formatMoney(l.unitMinor * l.quantity, currency)}
                    </p>
                  </div>
                  <Stepper
                    value={l.quantity}
                    min={0}
                    onChange={(q) => onQuantity(l.key, q)}
                    label={`${l.name} adedi`}
                  />
                </li>
              ))}
            </ul>
            <label className="mt-2 block">
              <span className="mb-2 block text-sm font-semibold">
                Sipariş notu <span className="font-normal text-muted">(isteğe bağlı)</span>
              </span>
              <textarea
                value={note}
                maxLength={500}
                rows={2}
                onChange={(e) => onNote(e.target.value)}
                placeholder="ör. çocuk sandalyesi rica ediyoruz"
                className="w-full resize-none rounded-xl border border-border bg-surface px-3 py-2.5 text-base outline-none focus:border-primary"
              />
            </label>
          </>
        )}
      </div>
    </Sheet>
  );
}

const STEP_INDEX: Record<string, number> = {
  placed: 0,
  pending_acceptance: 0,
  accepted: 1,
  preparing: 1,
  partially_ready: 2,
  ready: 2,
  picked_up: 2,
  served: 3,
  completed: 3,
};
const STEPS = ['Alındı', 'Hazırlanıyor', 'Hazır', 'Servis edildi'];

export function OrdersSheet({
  orders,
  currency,
  onClose,
  onPay,
}: {
  orders: GuestOrderView[];
  currency: string;
  onClose: () => void;
  /** Null while the restaurant takes no online payments or nothing is owed. */
  onPay: (() => void) | null;
}) {
  const fmt = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' });
  return (
    <Sheet
      labelledBy="orders-title"
      onClose={onClose}
      footer={
        onPay ? (
          <button
            type="button"
            onClick={onPay}
            className="flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-primary px-5 font-semibold text-primary-foreground transition hover:brightness-105"
          >
            <CreditCard className="size-5" aria-hidden /> Kartla öde
          </button>
        ) : undefined
      }
    >
      <div className="p-5">
        <h2 id="orders-title" className="pr-10 text-xl font-semibold">
          Siparişlerim
        </h2>
        <p className="mt-1 text-sm text-muted">
          Bu masadan, bu cihazla verdiğiniz siparişler. Durumlar otomatik güncellenir.
        </p>
        {orders.length === 0 ? (
          <p className="py-12 text-center text-sm text-muted">Henüz sipariş vermediniz.</p>
        ) : (
          <ul className="mt-4 space-y-4">
            {orders.map((o) => {
              const stopped = o.status === 'cancelled' || o.status === 'rejected';
              const step = STEP_INDEX[o.status] ?? 0;
              return (
                <li key={o.id} className="rounded-2xl border border-border p-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold">Sipariş #{o.orderNumber}</p>
                    <span className="inline-flex items-center gap-1 text-xs text-muted">
                      <Clock className="size-3" aria-hidden /> {fmt.format(new Date(o.createdAt))}
                    </span>
                  </div>
                  {stopped ? (
                    <p className="mt-3 rounded-xl bg-danger/10 px-3 py-2 text-sm font-medium text-danger">
                      {ORDER_STATUS_LABELS[o.status]}. Lütfen personelle görüşün.
                    </p>
                  ) : (
                    <ol
                      className="mt-3 grid grid-cols-4 gap-1"
                      aria-label={`Durum: ${ORDER_STATUS_LABELS[o.status]}`}
                    >
                      {STEPS.map((label, i) => (
                        <li key={label} className="space-y-1.5">
                          <span
                            className={`block h-1.5 rounded-full transition-colors ${i <= step ? 'bg-primary' : 'bg-surface-muted'}`}
                            aria-hidden
                          />
                          <span
                            className={`block text-[11px] leading-tight ${i === step ? 'font-semibold text-foreground' : 'text-muted'}`}
                          >
                            {i === 0 && o.status === 'pending_acceptance' ? 'Onay bekliyor' : label}
                          </span>
                        </li>
                      ))}
                    </ol>
                  )}
                  <ul className="mt-3 space-y-1 text-sm">
                    {o.items.map((i, idx) => (
                      <li key={idx} className="flex justify-between gap-2">
                        <span>
                          {i.quantity} × {i.name}
                        </span>
                        <span className="tabular-nums text-muted">
                          {formatMoney(i.lineTotalMinor, currency)}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 flex justify-between border-t border-border pt-2 text-sm font-semibold">
                    <span>Toplam</span>
                    <span className="tabular-nums">{formatMoney(o.totalMinor, currency)}</span>
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Sheet>
  );
}
