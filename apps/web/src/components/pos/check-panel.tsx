'use client';

import {
  Ban,
  Banknote,
  CreditCard,
  Percent,
  Printer,
  RotateCcw,
  Undo2,
  Wallet,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CheckDetail, PaymentView, RefundView } from '@cosmospos/types';
import { useSession } from '../session/session-provider';
import { Alert } from '../ui/alert';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Segmented } from '../ui/data';
import { FormField, Input, Textarea } from '../ui/form';
import { ConfirmDialog, Modal, useToast } from '../ui/overlay';
import { api, ApiError } from '../../lib/auth-client';
import {
  CHECK_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_PROVIDER_LABELS,
  PAYMENT_STATUS_LABELS,
} from '../../lib/menu-labels';
import { formatMoney, formatPercentBps, inputToMinor, minorToInput } from '../../lib/money';
import { errorMessage, fieldErrors } from '../../lib/use-api';
import { CheckCustomer } from './check-customer';
import { printSlip, Receipt } from './receipt';

type Method = 'cash' | 'card_manual' | 'other';

const METHOD_ICONS = { cash: Banknote, card_manual: CreditCard, other: Wallet } as const;

/** Cash notes for quick "received" buttons, rounded up from the amount. */
function cashSuggestions(amount: number): number[] {
  const notes = [5000, 10000, 20000, 50000, 100000];
  const out = new Set<number>([amount]);
  for (const n of notes) if (n >= amount) out.add(n);
  for (const step of [1000, 5000, 10000]) out.add(Math.ceil(amount / step) * step);
  return [...out]
    .filter((v) => v >= amount)
    .sort((a, b) => a - b)
    .slice(0, 5);
}

const byCardProvider = (p: PaymentView) => p.provider === 'iyzico' || p.provider === 'paytr';
/** What can still be given back; a refund waiting for the provider keeps its amount. */
const refundable = (p: PaymentView) =>
  p.status === 'succeeded' || p.status === 'partially_refunded'
    ? p.amountMinor -
      p.refundedMinor -
      p.refunds.reduce((n, r) => n + (r.status === 'pending' ? r.amountMinor : 0), 0)
    : 0;

export function CheckPanel({
  check,
  onChange,
}: {
  check: CheckDetail;
  onChange: (next: CheckDetail) => void;
}) {
  const { can } = useSession();
  const toast = useToast();
  const branchId = check.branch.id;
  const open = check.status === 'open' || check.status === 'partially_paid';
  const m = (v: number) => formatMoney(v, check.currency);

  // --- payment form --------------------------------------------------------------------
  const [method, setMethod] = useState<Method>('cash');
  const [amount, setAmount] = useState('');
  const [tendered, setTendered] = useState('');
  const [tip, setTip] = useState('');
  const [reference, setReference] = useState('');
  const [split, setSplit] = useState(1);
  const [paying, setPaying] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const payKey = useRef<string | null>(null);

  useEffect(() => {
    setAmount(minorToInput(check.remainingMinor));
    setTendered('');
    setTip('');
    setReference('');
    setSplit(1);
    setErrors({});
    payKey.current = null;
  }, [check.id, check.remainingMinor]);
  // Any edit means a different payment: a new idempotency key.
  useEffect(() => {
    payKey.current = null;
  }, [method, amount, tendered, tip, reference]);

  const amountMinor = inputToMinor(amount) ?? 0;
  const tipMinor = inputToMinor(tip) ?? 0;
  const tenderedMinor = inputToMinor(tendered);
  const change = method === 'cash' && tenderedMinor ? tenderedMinor - amountMinor - tipMinor : null;
  const suggestions = useMemo(
    () => cashSuggestions(amountMinor + tipMinor),
    [amountMinor, tipMinor],
  );

  const pay = async () => {
    setErrors({});
    if (amountMinor <= 0) {
      setErrors({ amountMinor: 'Tutar girin.' });
      return;
    }
    setPaying(true);
    payKey.current ??= crypto.randomUUID();
    try {
      const next = await api<CheckDetail>(`/checks/${check.id}/payments`, {
        method: 'POST',
        body: {
          idempotencyKey: payKey.current,
          method,
          amountMinor,
          tipMinor,
          tenderedMinor: method === 'cash' ? tenderedMinor : null,
          reference: method === 'cash' ? null : reference.trim() || null,
        },
      });
      payKey.current = null;
      toast.success(
        change && change > 0
          ? `${m(amountMinor)} alındı. Para üstü: ${m(change)}`
          : `${m(amountMinor)} alındı.`,
      );
      onChange(next);
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setPaying(false);
    }
  };

  // --- discount / void / refund dialogs ----------------------------------------------------
  const [discountOpen, setDiscountOpen] = useState(false);
  const [discountKind, setDiscountKind] = useState<'percent' | 'amount'>('percent');
  const [discountValue, setDiscountValue] = useState('');
  const [reason, setReason] = useState('');
  const [voiding, setVoiding] = useState<CheckDetail['lines'][number] | null>(null);
  const [reversing, setReversing] = useState<string | null>(null);
  const [refunding, setRefunding] = useState<PaymentView | null>(null);
  const [refundAmount, setRefundAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const refundKey = useRef<string | null>(null);
  const [resolving, setResolving] = useState<RefundView | null>(null);

  const act = async (
    path: string,
    body: unknown,
    success: string | ((next: CheckDetail) => string),
    close: () => void,
  ) => {
    setBusy(true);
    try {
      const next = await api<CheckDetail>(path, { method: 'POST', body });
      toast.success(typeof success === 'string' ? success : success(next));
      close();
      onChange(next);
    } catch (err) {
      // The server answered: a retry is a new refund. After a lost connection it is the same one.
      if (err instanceof ApiError) refundKey.current = null;
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const reversed = new Set(check.adjustments.map((a) => a.reversesId).filter(Boolean));
  const discounts = check.adjustments.filter((a) => a.type === 'discount');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">
            {check.table ? `Masa ${check.table.number}` : (check.label ?? 'Masasız')}{' '}
            <span className="text-base font-normal text-muted">· Adisyon #{check.checkNumber}</span>
          </h2>
          <p className="text-sm text-muted">
            {new Date(check.openedAt).toLocaleString('tr-TR', {
              dateStyle: 'short',
              timeStyle: 'short',
            })}{' '}
            açıldı
            {check.inProgress > 0 ? ` · ${check.inProgress} sipariş hâlâ mutfakta/serviste` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={open ? (check.status === 'partially_paid' ? 'warning' : 'info') : 'success'}>
            {CHECK_STATUS_LABELS[check.status]}
          </Badge>
          <Button
            variant="secondary"
            size="sm"
            onClick={printSlip}
            icon={<Printer className="size-4" aria-hidden />}
          >
            Fiş yazdır
          </Button>
        </div>
      </div>
      <CheckCustomer
        check={check}
        canLink={open && can('payment.collect', branchId)}
        onChange={onChange}
      />

      {/* Lines */}
      <section className="rounded-card-lg border border-border bg-surface">
        <ul className="divide-y divide-border">
          {check.lines.map((l) => (
            <li
              key={l.id}
              className={`flex items-start gap-3 px-4 py-2.5 ${l.isVoided ? 'opacity-50' : ''}`}
            >
              <div className="min-w-0 flex-1">
                <div className={`font-medium ${l.isVoided ? 'line-through' : ''}`}>
                  <span className="tabular-nums">{l.quantity}×</span> {l.name}
                </div>
                <div className="text-xs text-muted">
                  #{l.orderNumber}
                  {l.added.length ? ` · + ${l.added.join(', ')}` : ''}
                  {l.removed.length ? ` · − ${l.removed.join(', ')}` : ''}
                  {l.isVoided ? ' · iptal edildi' : ''}
                </div>
              </div>
              <span className="tabular-nums">{m(l.amountMinor)}</span>
              {open && !l.isVoided && can('check.manage', branchId) ? (
                <button
                  type="button"
                  onClick={() => {
                    setReason('');
                    setVoiding(l);
                  }}
                  className="inline-flex size-8 cursor-pointer items-center justify-center rounded-md text-muted transition hover:bg-danger/10 hover:text-danger"
                  aria-label={`${l.name} satırını iptal et`}
                  title="Satırı iptal et"
                >
                  <Ban className="size-4" aria-hidden />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
        <dl className="space-y-1 border-t border-border px-4 py-3 text-sm">
          <div className="flex justify-between">
            <dt className="text-muted">Ara toplam</dt>
            <dd className="tabular-nums">{m(check.subtotalMinor)}</dd>
          </div>
          {discounts.map((d) => (
            <div key={d.id} className="flex items-center justify-between gap-2">
              <dt className={`text-muted ${reversed.has(d.id) ? 'line-through' : ''}`}>
                İndirim {d.rateBps ? formatPercentBps(d.rateBps) : ''} · {d.reason}
              </dt>
              <dd className="flex items-center gap-1 tabular-nums">
                {reversed.has(d.id) ? (
                  <span className="text-xs text-muted">geri alındı</span>
                ) : (
                  `−${m(d.amountMinor)}`
                )}
                {open && !reversed.has(d.id) && can('check.discount', branchId) ? (
                  <button
                    type="button"
                    onClick={() => setReversing(d.id)}
                    className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-muted hover:bg-surface-muted"
                    aria-label="İndirimi geri al"
                    title="İndirimi geri al"
                  >
                    <Undo2 className="size-3.5" aria-hidden />
                  </button>
                ) : null}
              </dd>
            </div>
          ))}
          {check.taxes.map((t) => (
            <div key={t.rateBps} className="flex justify-between text-xs text-muted">
              <dt>
                KDV {formatPercentBps(t.rateBps)} · matrah {m(t.baseMinor)}
              </dt>
              <dd className="tabular-nums">{m(t.taxMinor)}</dd>
            </div>
          ))}
          <div className="flex justify-between pt-1 text-base font-semibold">
            <dt>Toplam</dt>
            <dd className="tabular-nums">{m(check.totalMinor)}</dd>
          </div>
          {check.paidMinor > 0 ? (
            <div className="flex justify-between">
              <dt className="text-muted">Ödenen</dt>
              <dd className="tabular-nums text-success">{m(check.paidMinor)}</dd>
            </div>
          ) : null}
          {open ? (
            <div className="flex justify-between text-lg font-bold">
              <dt>Kalan</dt>
              <dd className="tabular-nums">{m(check.remainingMinor)}</dd>
            </div>
          ) : null}
        </dl>
        {open && can('check.discount', branchId) ? (
          <div className="border-t border-border px-4 py-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setDiscountValue('');
                setReason('');
                setDiscountOpen(true);
              }}
              icon={<Percent className="size-4" aria-hidden />}
            >
              İndirim uygula
            </Button>
          </div>
        ) : null}
      </section>

      {/* Payment form */}
      {open && can('payment.collect', branchId) ? (
        <section
          className="rounded-card-lg border border-primary/40 bg-surface p-4"
          aria-labelledby="pay-title"
        >
          <h3 id="pay-title" className="mb-3 font-semibold">
            Tahsilat
          </h3>
          <div className="mb-4 grid grid-cols-3 gap-2" role="radiogroup" aria-label="Ödeme yöntemi">
            {(['cash', 'card_manual', 'other'] as const).map((k) => {
              const Icon = METHOD_ICONS[k];
              return (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={method === k}
                  onClick={() => setMethod(k)}
                  className={`flex min-h-14 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 px-2 text-sm font-medium transition ${
                    method === k
                      ? 'border-primary bg-primary/10 text-foreground'
                      : 'border-border hover:bg-surface-muted'
                  }`}
                >
                  <Icon className="size-5" aria-hidden />
                  {PAYMENT_METHOD_LABELS[k]}
                </button>
              );
            })}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Tutar" required error={errors.amountMinor}>
              <Input
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </FormField>
            <FormField
              label="Kişi başı böl"
              hint={
                split > 1
                  ? `${split} kişi · kişi başı ${m(Math.ceil(check.remainingMinor / split))}`
                  : 'Kalanı eşit bölmek için kişi sayısı'
              }
            >
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  aria-label="Kişi azalt"
                  disabled={split <= 1}
                  onClick={() => {
                    const n = split - 1;
                    setSplit(n);
                    setAmount(minorToInput(Math.ceil(check.remainingMinor / n)));
                  }}
                >
                  −
                </Button>
                <span className="min-w-8 text-center font-semibold tabular-nums">{split}</span>
                <Button
                  variant="secondary"
                  size="sm"
                  aria-label="Kişi artır"
                  disabled={split >= 20}
                  onClick={() => {
                    const n = split + 1;
                    setSplit(n);
                    setAmount(minorToInput(Math.ceil(check.remainingMinor / n)));
                  }}
                >
                  +
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSplit(1);
                    setAmount(minorToInput(check.remainingMinor));
                  }}
                >
                  Kalanın tamamı
                </Button>
              </div>
            </FormField>
            {method === 'cash' ? (
              <FormField
                label="Alınan nakit"
                optional
                error={errors.tenderedMinor}
                hint={
                  change !== null
                    ? change >= 0
                      ? `Para üstü: ${m(change)}`
                      : 'Alınan nakit yetersiz'
                    : undefined
                }
              >
                <div className="space-y-2">
                  <Input
                    inputMode="decimal"
                    value={tendered}
                    onChange={(e) => setTendered(e.target.value)}
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {suggestions.map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setTendered(minorToInput(v))}
                        className="h-8 cursor-pointer rounded-full border border-border px-3 text-xs font-medium tabular-nums hover:bg-surface-muted"
                      >
                        {m(v)}
                      </button>
                    ))}
                  </div>
                </div>
              </FormField>
            ) : (
              <FormField
                label={method === 'card_manual' ? 'Slip / provizyon no' : 'Açıklama'}
                optional
                error={errors.reference}
              >
                <Input
                  value={reference}
                  maxLength={80}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder={method === 'card_manual' ? 'ör. 004217' : 'ör. yemek kartı'}
                />
              </FormField>
            )}
            <FormField label="Bahşiş" optional error={errors.tipMinor}>
              <Input
                inputMode="decimal"
                value={tip}
                onChange={(e) => setTip(e.target.value)}
                placeholder="0"
              />
            </FormField>
          </div>
          {method === 'card_manual' ? (
            <p className="mt-3 text-xs text-muted">
              Kart ödemesi işletmenin kendi POS cihazından çekilir; burada yalnızca kaydı tutulur.
              Online kart tahsilatı için ödeme kuruluşu entegrasyonu bekleniyor.
            </p>
          ) : null}
          <Button block size="lg" className="mt-4" loading={paying} onClick={pay}>
            {m(amountMinor + tipMinor)} tahsil et
          </Button>
        </section>
      ) : null}

      {/* Payments */}
      {check.payments.length > 0 ? (
        <section className="rounded-card-lg border border-border bg-surface">
          <h3 className="border-b border-border px-4 py-3 font-semibold">Ödemeler</h3>
          <ul className="divide-y divide-border">
            {check.payments.map((p) => (
              <li key={p.id} className="px-4 py-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-medium">{PAYMENT_METHOD_LABELS[p.method]}</span>{' '}
                    <span className="tabular-nums">{m(p.amountMinor)}</span>
                    {p.tipMinor ? (
                      <span className="text-muted"> + bahşiş {m(p.tipMinor)}</span>
                    ) : null}
                    <div className="text-xs text-muted">
                      {p.collectedAt
                        ? new Date(p.collectedAt).toLocaleTimeString('tr-TR', {
                            timeStyle: 'short',
                          })
                        : ''}
                      {p.collectedBy ? ` · ${p.collectedBy}` : ''}
                      {p.provider ? ` · ${PAYMENT_PROVIDER_LABELS[p.provider] ?? p.provider}` : ''}
                      {p.reference ? ` · ${p.reference}` : ''}
                      {p.changeMinor ? ` · para üstü ${m(p.changeMinor)}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge
                      tone={
                        p.status === 'succeeded'
                          ? 'success'
                          : p.status === 'failed'
                            ? 'danger'
                            : 'warning'
                      }
                    >
                      {PAYMENT_STATUS_LABELS[p.status]}
                    </Badge>
                    {can('payment.refund', branchId) && refundable(p) > 0 ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setRefundAmount(minorToInput(refundable(p)));
                          setReason('');
                          refundKey.current = null;
                          setRefunding(p);
                        }}
                        icon={<RotateCcw className="size-4" aria-hidden />}
                      >
                        İade
                      </Button>
                    ) : null}
                  </div>
                </div>
                {p.refunds.map((r) => (
                  <div
                    key={r.id}
                    className="mt-1 flex flex-wrap items-center gap-2 text-xs text-danger"
                  >
                    <span>
                      {r.status === 'pending'
                        ? 'İade sonucu bekleniyor'
                        : r.status === 'failed'
                          ? 'İade yapılamadı'
                          : 'İade'}{' '}
                      {m(r.amountMinor)} · {r.reason}
                      {r.requestedBy ? ` · ${r.requestedBy}` : ''}
                    </span>
                    {r.status === 'pending' && can('payment.refund', branchId) ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setReason('');
                          setResolving(r);
                        }}
                      >
                        Sonuçlandır
                      </Button>
                    ) : null}
                  </div>
                ))}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {check.status === 'paid' ? (
        <Alert tone="info" title="Ödendi">
          Ödeme tamamlandı. Masadaki son ürün servis edilince adisyon kapanır ve masa boşalır.
        </Alert>
      ) : check.status === 'closed' ? (
        <Alert tone="success" title="Adisyon kapandı">
          {check.closedAt
            ? `${new Date(check.closedAt).toLocaleTimeString('tr-TR', { timeStyle: 'short' })} itibarıyla kapandı. `
            : ''}
          İade gerekiyorsa ilgili ödemeden yapılabilir.
        </Alert>
      ) : null}

      <Receipt check={check} />

      {/* Dialogs */}
      <Modal
        open={discountOpen}
        onClose={() => setDiscountOpen(false)}
        title="İndirim uygula"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDiscountOpen(false)}>
              Vazgeç
            </Button>
            <Button
              loading={busy}
              onClick={() => {
                const value =
                  discountKind === 'percent'
                    ? Number(discountValue)
                    : (inputToMinor(discountValue) ?? 0);
                void act(
                  `/checks/${check.id}/discounts`,
                  { kind: discountKind, value: Math.round(value), reason: reason.trim() },
                  'İndirim uygulandı.',
                  () => setDiscountOpen(false),
                );
              }}
            >
              Uygula
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Segmented
            label="İndirim türü"
            value={discountKind}
            onChange={setDiscountKind}
            options={[
              { value: 'percent', label: 'Yüzde' },
              { value: 'amount', label: 'Tutar' },
            ]}
          />
          <FormField label={discountKind === 'percent' ? 'Yüzde (%)' : 'Tutar (₺)'} required>
            <Input
              inputMode="decimal"
              value={discountValue}
              onChange={(e) => setDiscountValue(e.target.value)}
            />
          </FormField>
          <FormField label="Gerekçe" required hint="Denetim kaydına yazılır.">
            <Textarea
              rows={2}
              maxLength={280}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="ör. Müdavim indirimi"
            />
          </FormField>
        </div>
      </Modal>

      <ConfirmDialog
        open={voiding !== null}
        onClose={() => setVoiding(null)}
        title={voiding ? `${voiding.quantity}× ${voiding.name} hesaptan düşülsün mü?` : ''}
        description="Satır adisyonda iptal olarak kalır ve denetim kaydına yazılır."
        confirmLabel="Satırı iptal et"
        loading={busy}
        onConfirm={() =>
          voiding &&
          act(
            `/checks/${check.id}/items/${voiding.id}/void`,
            { reason: reason.trim() },
            'Satır iptal edildi.',
            () => setVoiding(null),
          )
        }
      >
        <FormField label="Gerekçe" required>
          <Textarea
            rows={2}
            maxLength={280}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="ör. İkram"
          />
        </FormField>
      </ConfirmDialog>

      <ConfirmDialog
        open={reversing !== null}
        onClose={() => setReversing(null)}
        title="İndirim geri alınsın mı?"
        description="İndirim silinmez; karşı kayıtla geri alınır."
        confirmLabel="Geri al"
        tone="primary"
        loading={busy}
        onConfirm={() =>
          reversing &&
          act(
            `/checks/${check.id}/discounts/${reversing}/reverse`,
            {},
            'İndirim geri alındı.',
            () => setReversing(null),
          )
        }
      />

      <ConfirmDialog
        open={refunding !== null}
        onClose={() => setRefunding(null)}
        title="İade"
        description={
          refunding
            ? byCardProvider(refunding)
              ? `En fazla ${m(refundable(refunding))} iade edilebilir. Tutar ${PAYMENT_PROVIDER_LABELS[refunding.provider!]} üzerinden müşterinin kartına geri gönderilir; bu işlem geri alınamaz.`
              : `${PAYMENT_METHOD_LABELS[refunding.method]} ödemesinden en fazla ${m(refundable(refunding))} iade edilebilir. Parayı müşteriye aynı yöntemle (nakit / POS cihazından) geri verin.`
            : undefined
        }
        confirmLabel={refunding && byCardProvider(refunding) ? 'Karta iade et' : 'İadeyi kaydet'}
        loading={busy}
        onConfirm={() => {
          if (!refunding) return;
          refundKey.current ??= crypto.randomUUID();
          void act(
            `/payments/${refunding.id}/refunds`,
            {
              idempotencyKey: refundKey.current,
              amountMinor: inputToMinor(refundAmount) ?? 0,
              reason: reason.trim(),
            },
            (next) =>
              next.payments
                .find((p) => p.id === refunding.id)
                ?.refunds.some((r) => r.status === 'pending')
                ? 'Ödeme kuruluşu henüz yanıt vermedi; iadeyi sonuçlandırmanız gerekecek.'
                : 'İade kaydedildi.',
            () => setRefunding(null),
          );
        }}
      >
        <div className="space-y-4">
          <FormField label="Tutar" required>
            <Input
              inputMode="decimal"
              value={refundAmount}
              onChange={(e) => setRefundAmount(e.target.value)}
            />
          </FormField>
          <FormField label="Gerekçe" required>
            <Textarea
              rows={2}
              maxLength={280}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="ör. Müşteri şikâyeti"
            />
          </FormField>
        </div>
      </ConfirmDialog>

      <Modal
        open={resolving !== null}
        onClose={() => setResolving(null)}
        title="İade gerçekleşti mi?"
        footer={
          <>
            {(
              [
                ['failed', 'Hayır, yapılmadı'],
                ['succeeded', 'Evet, iade edildi'],
              ] as const
            ).map(([outcome, label]) => (
              <Button
                key={outcome}
                variant={outcome === 'succeeded' ? 'primary' : 'secondary'}
                loading={busy}
                onClick={() =>
                  resolving &&
                  void act(
                    `/refunds/${resolving.id}/resolve`,
                    { outcome, note: reason.trim() },
                    'İade sonuçlandırıldı.',
                    () => setResolving(null),
                  )
                }
              >
                {label}
              </Button>
            ))}
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-muted">
            Ödeme kuruluşundan yanıt alınamadı. Kuruluşun panelinde{' '}
            {resolving ? m(resolving.amountMinor) : ''} tutarındaki iadeyi kontrol edip sonucu
            işaretleyin.
          </p>
          <FormField label="Not" required>
            <Textarea
              rows={2}
              maxLength={280}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="ör. Panelde iade görünüyor"
            />
          </FormField>
        </div>
      </Modal>
    </div>
  );
}
