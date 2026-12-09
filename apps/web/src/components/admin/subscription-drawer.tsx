'use client';

import { Ban, CheckCircle2, FilePlus2, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { InvoiceView, PlanView, PlatformSubscriptionDetail } from '@cosmospos/types';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { FormField, Input, Select, Switch, Textarea } from '../ui/form';
import { LoadingRows } from '../ui/layout';
import { Drawer, Modal, useToast } from '../ui/overlay';
import { api } from '../../lib/auth-client';
import {
  BILLING_CYCLE_LABELS,
  formatDate,
  INVOICE_METHOD_LABELS,
  INVOICE_STATUS_LABELS,
  INVOICE_STATUS_TONES,
  LIMIT_LABELS,
  MODULE_LABELS,
  SUBSCRIPTION_STATUS_LABELS,
  SUBSCRIPTION_STATUS_TONES,
} from '../../lib/billing';
import { formatMoney, inputToMinor } from '../../lib/money';
import { errorMessage, fieldErrors, useApi } from '../../lib/use-api';

const dateInput = (iso: string | null) => (iso ? iso.slice(0, 10) : '');
/** End of the chosen day (UTC) so a period "until 31 Dec" includes that day. */
const endOfDay = (d: string) => new Date(`${d}T23:59:59.000Z`).toISOString();
const startOfDay = (d: string) => new Date(`${d}T00:00:00.000Z`).toISOString();

type OverrideState = Record<string, { on: boolean; value: string }>;

export function SubscriptionDrawer({
  tenantId,
  onClose,
  onChanged,
}: {
  tenantId: string | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const toast = useToast();
  const detail = useApi<PlatformSubscriptionDetail>(
    tenantId ? `/platform/tenants/${tenantId}/subscription` : null,
  );
  const plans = useApi<PlanView[]>(tenantId ? '/platform/plans/full' : null);
  const d = detail.data;
  const [busy, setBusy] = useState(false);
  const [decisionNote, setDecisionNote] = useState('');
  const [form, setForm] = useState({
    planId: '',
    billingCycle: 'monthly',
    status: 'active',
    trialEndsAt: '',
    currentPeriodEnd: '',
    cancelAtPeriodEnd: false,
    reason: '',
  });
  const [overrides, setOverrides] = useState<OverrideState>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [inv, setInv] = useState({
    periodStart: '',
    periodEnd: '',
    subtotal: '',
    taxRate: '',
    dueAt: '',
    note: '',
  });
  const [paying, setPaying] = useState<InvoiceView | null>(null);
  const [pay, setPay] = useState({ method: 'bank_transfer', reference: '', paidAt: '' });
  const [voiding, setVoiding] = useState<InvoiceView | null>(null);
  const [voidReason, setVoidReason] = useState('');

  useEffect(() => {
    if (!d) return;
    const s = d.subscription;
    setForm({
      planId: s.plan.id,
      billingCycle: s.billingCycle,
      status: s.status,
      trialEndsAt: dateInput(s.trialEndsAt),
      currentPeriodEnd: dateInput(s.currentPeriodEnd),
      cancelAtPeriodEnd: s.cancelAtPeriodEnd,
      reason: '',
    });
    const o: OverrideState = {};
    for (const k of [...Object.keys(LIMIT_LABELS), ...Object.keys(MODULE_LABELS)]) {
      const v = s.featureOverrides[k];
      o[k] = { on: v !== undefined, value: v === undefined || v === null ? '' : String(v) };
    }
    setOverrides(o);
    setErrors({});
  }, [d]);

  const act = async (fn: () => Promise<PlatformSubscriptionDetail>, ok: string) => {
    setBusy(true);
    setErrors({});
    try {
      const next = await fn();
      detail.setData(() => next);
      toast.success(ok);
      onChanged();
      return true;
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (!d) return;
    const s = d.subscription;
    const body: Record<string, unknown> = { reason: form.reason };
    if (form.planId !== s.plan.id) body.planId = form.planId;
    if (form.billingCycle !== s.billingCycle) body.billingCycle = form.billingCycle;
    if (form.status !== s.status) body.status = form.status;
    if (form.trialEndsAt !== dateInput(s.trialEndsAt))
      body.trialEndsAt = form.trialEndsAt ? endOfDay(form.trialEndsAt) : null;
    if (form.currentPeriodEnd && form.currentPeriodEnd !== dateInput(s.currentPeriodEnd))
      body.currentPeriodEnd = endOfDay(form.currentPeriodEnd);
    if (form.cancelAtPeriodEnd !== s.cancelAtPeriodEnd)
      body.cancelAtPeriodEnd = form.cancelAtPeriodEnd;
    const fo: Record<string, number | boolean | null> = {};
    for (const [k, v] of Object.entries(overrides)) {
      const had = s.featureOverrides[k] !== undefined;
      if (!v.on) {
        if (had) fo[k] = null;
        continue;
      }
      const val = k.startsWith('limit.')
        ? v.value.trim() === ''
          ? null
          : Number(v.value)
        : v.value === 'true';
      // A switched-on limit needs a number; an empty field leaves it unchanged.
      if (k.startsWith('limit.') && val === null) continue;
      if (s.featureOverrides[k] !== val) fo[k] = val;
    }
    if (Object.keys(fo).length) body.featureOverrides = fo;
    void act(
      () => api(`/platform/tenants/${tenantId}/subscription`, { method: 'PATCH', body }),
      'Abonelik güncellendi.',
    );
  };

  const pending = d?.pendingRequest ?? null;

  return (
    <Drawer
      open={tenantId !== null}
      onClose={onClose}
      title={d ? d.tenant.name : 'Abonelik'}
      description={
        d
          ? `${d.subscription.plan.name} · ${BILLING_CYCLE_LABELS[d.subscription.billingCycle]}`
          : undefined
      }
    >
      {!d || !plans.data ? (
        <LoadingRows rows={8} />
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={SUBSCRIPTION_STATUS_TONES[d.subscription.status]} dot>
              {SUBSCRIPTION_STATUS_LABELS[d.subscription.status]}
            </Badge>
            {d.tenant.isDemo ? <Badge tone="warning">Demo</Badge> : null}
            <span className="text-sm text-muted">
              Dönem sonu {formatDate(d.subscription.currentPeriodEnd)}
              {d.subscription.trialEndsAt
                ? ` · deneme ${formatDate(d.subscription.trialEndsAt)}`
                : ''}
            </span>
          </div>

          {pending ? (
            <section className="rounded-xl border border-info/30 bg-info/5 p-4">
              <h3 className="font-semibold">Paket değişikliği talebi</h3>
              <p className="mt-1 text-sm">
                {pending.plan.name} · {BILLING_CYCLE_LABELS[pending.billingCycle]}
                <span className="text-muted">
                  {' '}
                  · {pending.requestedBy ?? '—'} · {formatDate(pending.createdAt)}
                </span>
              </p>
              {pending.note ? <p className="mt-1 text-sm text-muted">“{pending.note}”</p> : null}
              <div className="mt-3">
                <FormField label="Karar notu" optional>
                  <Input
                    value={decisionNote}
                    maxLength={500}
                    onChange={(e) => setDecisionNote(e.target.value)}
                  />
                </FormField>
              </div>
              <div className="mt-3 flex gap-2">
                <Button
                  size="sm"
                  loading={busy}
                  icon={<CheckCircle2 className="size-4" aria-hidden />}
                  onClick={() =>
                    void act(
                      () =>
                        api(`/platform/change-requests/${pending.id}/decision`, {
                          method: 'POST',
                          body: { approve: true, note: decisionNote || null },
                        }),
                      'Talep onaylandı, paket güncellendi.',
                    )
                  }
                >
                  Onayla ve uygula
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  loading={busy}
                  icon={<XCircle className="size-4" aria-hidden />}
                  onClick={() =>
                    void act(
                      () =>
                        api(`/platform/change-requests/${pending.id}/decision`, {
                          method: 'POST',
                          body: { approve: false, note: decisionNote || null },
                        }),
                      'Talep reddedildi.',
                    )
                  }
                >
                  Reddet
                </Button>
              </div>
            </section>
          ) : null}

          <section className="space-y-4">
            <h3 className="font-semibold">Abonelik</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Paket" error={errors.planId}>
                <Select
                  value={form.planId}
                  onChange={(e) => setForm((f) => ({ ...f, planId: e.target.value }))}
                >
                  {plans.data
                    .filter((p) => p.isActive)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </Select>
              </FormField>
              <FormField label="Ödeme dönemi">
                <Select
                  value={form.billingCycle}
                  onChange={(e) => setForm((f) => ({ ...f, billingCycle: e.target.value }))}
                >
                  <option value="monthly">Aylık</option>
                  <option value="yearly">Yıllık</option>
                </Select>
              </FormField>
              <FormField label="Durum" error={errors.status}>
                <Select
                  value={form.status}
                  onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
                >
                  {Object.entries(SUBSCRIPTION_STATUS_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField label="Deneme bitişi" optional error={errors.trialEndsAt}>
                <Input
                  type="date"
                  value={form.trialEndsAt}
                  onChange={(e) => setForm((f) => ({ ...f, trialEndsAt: e.target.value }))}
                />
              </FormField>
              <FormField label="Dönem sonu" error={errors.currentPeriodEnd}>
                <Input
                  type="date"
                  value={form.currentPeriodEnd}
                  onChange={(e) => setForm((f) => ({ ...f, currentPeriodEnd: e.target.value }))}
                />
              </FormField>
              <div className="flex items-end pb-2">
                <Switch
                  checked={form.cancelAtPeriodEnd}
                  onChange={(v) => setForm((f) => ({ ...f, cancelAtPeriodEnd: v }))}
                  label="Dönem sonunda bitir"
                />
              </div>
            </div>

            <details className="rounded-xl border border-border p-4">
              <summary className="cursor-pointer font-medium">
                Bu restorana özel limit ve modüller
              </summary>
              <p className="mt-2 text-xs text-muted">
                İşaretli olanlar paketteki değerin yerine geçer.
              </p>
              <div className="mt-3 space-y-3">
                {Object.entries(LIMIT_LABELS).map(([k, label]) => (
                  <div key={k} className="grid grid-cols-[1fr_8rem] items-center gap-3">
                    <Switch
                      checked={overrides[k]?.on ?? false}
                      onChange={(on) =>
                        setOverrides((o) => ({ ...o, [k]: { on, value: o[k]?.value ?? '' } }))
                      }
                      label={`${label} limiti`}
                    />
                    <Input
                      type="number"
                      min={0}
                      aria-label={`${label} limiti`}
                      disabled={!overrides[k]?.on}
                      value={overrides[k]?.value ?? ''}
                      onChange={(e) =>
                        setOverrides((o) => ({ ...o, [k]: { on: true, value: e.target.value } }))
                      }
                    />
                  </div>
                ))}
                {Object.entries(MODULE_LABELS).map(([k, label]) => (
                  <div key={k} className="grid grid-cols-[1fr_8rem] items-center gap-3">
                    <Switch
                      checked={overrides[k]?.on ?? false}
                      onChange={(on) =>
                        setOverrides((o) => ({ ...o, [k]: { on, value: o[k]?.value || 'true' } }))
                      }
                      label={label}
                    />
                    <Select
                      aria-label={label}
                      disabled={!overrides[k]?.on}
                      value={overrides[k]?.value || 'true'}
                      onChange={(e) =>
                        setOverrides((o) => ({ ...o, [k]: { on: true, value: e.target.value } }))
                      }
                    >
                      <option value="true">Açık</option>
                      <option value="false">Kapalı</option>
                    </Select>
                  </div>
                ))}
              </div>
            </details>

            <FormField label="Değişiklik gerekçesi" required error={errors.reason}>
              <Input
                value={form.reason}
                maxLength={280}
                onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))}
                placeholder="ör. Havale alındı, dönem uzatıldı"
              />
            </FormField>
            <Button loading={busy} onClick={save} disabled={form.reason.trim().length < 3}>
              Kaydet
            </Button>
          </section>

          <section>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-semibold">Faturalar</h3>
              <Button
                size="sm"
                variant="secondary"
                icon={<FilePlus2 className="size-4" aria-hidden />}
                onClick={() => {
                  const start =
                    dateInput(d.subscription.currentPeriodEnd) ||
                    new Date().toISOString().slice(0, 10);
                  const plan = plans.data?.find((p) => p.id === d.subscription.plan.id);
                  const price = plan
                    ? d.subscription.billingCycle === 'yearly'
                      ? plan.priceYearlyMinor
                      : plan.priceMonthlyMinor
                    : 0;
                  const end = new Date(`${start}T00:00:00Z`);
                  if (d.subscription.billingCycle === 'yearly')
                    end.setUTCFullYear(end.getUTCFullYear() + 1);
                  else end.setUTCMonth(end.getUTCMonth() + 1);
                  setInv({
                    periodStart: start,
                    periodEnd: end.toISOString().slice(0, 10),
                    subtotal: price ? String(price / 100) : '',
                    taxRate: '',
                    dueAt: '',
                    note: '',
                  });
                  setErrors({});
                  setInvoiceOpen(true);
                }}
              >
                Fatura oluştur
              </Button>
            </div>
            {d.invoices.length === 0 ? (
              <p className="text-sm text-muted">Fatura yok.</p>
            ) : (
              <ul className="divide-y divide-border rounded-xl border border-border">
                {d.invoices.map((i) => (
                  <li
                    key={i.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                  >
                    <div>
                      <div className="font-medium">
                        {i.number} · {formatMoney(i.totalMinor)}
                      </div>
                      <div className="text-xs text-muted">
                        {formatDate(i.periodStart)} – {formatDate(i.periodEnd)}
                        {i.paidAt
                          ? ` · ${INVOICE_METHOD_LABELS[i.paymentMethod ?? ''] ?? ''} ${i.providerReference ?? ''}`
                          : ''}
                        {i.note ? ` · ${i.note}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone={INVOICE_STATUS_TONES[i.status]}>
                        {INVOICE_STATUS_LABELS[i.status]}
                      </Badge>
                      {i.status === 'open' ? (
                        <>
                          <Button
                            size="sm"
                            onClick={() => {
                              setPay({ method: 'bank_transfer', reference: '', paidAt: '' });
                              setPaying(i);
                            }}
                          >
                            Ödendi
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={<Ban className="size-4" aria-hidden />}
                            onClick={() => {
                              setVoidReason('');
                              setVoiding(i);
                            }}
                          >
                            İptal
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      <Modal
        open={invoiceOpen}
        onClose={() => setInvoiceOpen(false)}
        title="Abonelik faturası oluştur"
        description="Online tahsilat entegrasyonu bekleniyor; fatura havale/EFT ile ödenmek üzere açılır. Resmî e-fatura kesimi ayrıca yapılmalıdır."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setInvoiceOpen(false)}>
              Vazgeç
            </Button>
            <Button
              loading={busy}
              onClick={async () => {
                const ok = await act(
                  () =>
                    api(`/platform/tenants/${tenantId}/invoices`, {
                      method: 'POST',
                      body: {
                        periodStart: startOfDay(inv.periodStart),
                        periodEnd: endOfDay(inv.periodEnd),
                        subtotalMinor: inputToMinor(inv.subtotal) ?? -1,
                        taxRatePercent:
                          inv.taxRate.trim() === '' ? -1 : Number(inv.taxRate.replace(',', '.')),
                        dueAt: inv.dueAt ? endOfDay(inv.dueAt) : null,
                        note: inv.note || null,
                      },
                    }),
                  'Fatura oluşturuldu.',
                );
                if (ok) setInvoiceOpen(false);
              }}
            >
              Oluştur
            </Button>
          </div>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Dönem başı" required error={errors.periodStart}>
            <Input
              type="date"
              value={inv.periodStart}
              onChange={(e) => setInv((v) => ({ ...v, periodStart: e.target.value }))}
            />
          </FormField>
          <FormField label="Dönem sonu" required error={errors.periodEnd}>
            <Input
              type="date"
              value={inv.periodEnd}
              onChange={(e) => setInv((v) => ({ ...v, periodEnd: e.target.value }))}
            />
          </FormField>
          <FormField label="Tutar, vergi hariç (₺)" required error={errors.subtotalMinor}>
            <Input
              inputMode="decimal"
              value={inv.subtotal}
              onChange={(e) => setInv((v) => ({ ...v, subtotal: e.target.value }))}
            />
          </FormField>
          <FormField
            label="KDV oranı (%)"
            required
            error={errors.taxRatePercent}
            hint="Mali müşavirinizle doğrulayın."
          >
            <Input
              inputMode="decimal"
              value={inv.taxRate}
              onChange={(e) => setInv((v) => ({ ...v, taxRate: e.target.value }))}
            />
          </FormField>
          <FormField label="Son ödeme günü" optional error={errors.dueAt}>
            <Input
              type="date"
              value={inv.dueAt}
              onChange={(e) => setInv((v) => ({ ...v, dueAt: e.target.value }))}
            />
          </FormField>
          <FormField label="Not" optional>
            <Input
              maxLength={280}
              value={inv.note}
              onChange={(e) => setInv((v) => ({ ...v, note: e.target.value }))}
            />
          </FormField>
        </div>
      </Modal>

      <Modal
        open={paying !== null}
        onClose={() => setPaying(null)}
        title={`${paying?.number ?? ''} ödendi olarak kaydedilsin mi?`}
        description="Yalnızca hesabınıza gerçekten ulaşan ödemeleri kaydedin. Kayıt aboneliği etkinleştirir ve fatura dönemi sonuna kadar uzatır."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPaying(null)}>
              Vazgeç
            </Button>
            <Button
              loading={busy}
              onClick={async () => {
                if (!paying) return;
                const ok = await act(
                  () =>
                    api(`/platform/invoices/${paying.id}/paid`, {
                      method: 'POST',
                      body: {
                        paymentMethod: pay.method,
                        reference: pay.reference,
                        ...(pay.paidAt
                          ? { paidAt: new Date(`${pay.paidAt}T12:00:00Z`).toISOString() }
                          : {}),
                      },
                    }),
                  'Ödeme kaydedildi.',
                );
                if (ok) setPaying(null);
              }}
            >
              Ödemeyi kaydet
            </Button>
          </div>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Yöntem">
            <Select
              value={pay.method}
              onChange={(e) => setPay((p) => ({ ...p, method: e.target.value }))}
            >
              {Object.entries(INVOICE_METHOD_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Ödeme tarihi" optional>
            <Input
              type="date"
              max={new Date().toISOString().slice(0, 10)}
              value={pay.paidAt}
              onChange={(e) => setPay((p) => ({ ...p, paidAt: e.target.value }))}
            />
          </FormField>
          <div className="sm:col-span-2">
            <FormField label="Dekont / referans no" required error={errors.reference}>
              <Input
                maxLength={120}
                value={pay.reference}
                onChange={(e) => setPay((p) => ({ ...p, reference: e.target.value }))}
              />
            </FormField>
          </div>
        </div>
      </Modal>

      <Modal
        open={voiding !== null}
        onClose={() => setVoiding(null)}
        title={`${voiding?.number ?? ''} iptal edilsin mi?`}
        description="Fatura silinmez, iptal olarak işaretlenir."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setVoiding(null)}>
              Vazgeç
            </Button>
            <Button
              variant="danger"
              loading={busy}
              disabled={voidReason.trim().length < 3}
              onClick={async () => {
                if (!voiding) return;
                const ok = await act(
                  () =>
                    api(`/platform/invoices/${voiding.id}/void`, {
                      method: 'POST',
                      body: { reason: voidReason.trim() },
                    }),
                  'Fatura iptal edildi.',
                );
                if (ok) setVoiding(null);
              }}
            >
              İptal et
            </Button>
          </div>
        }
      >
        <FormField label="Gerekçe" required>
          <Textarea
            rows={2}
            maxLength={280}
            value={voidReason}
            onChange={(e) => setVoidReason(e.target.value)}
          />
        </FormField>
      </Modal>
    </Drawer>
  );
}
