'use client';

import { Check, CreditCard, Minus, Send } from 'lucide-react';
import { useState } from 'react';
import type { PlanView, TenantSubscriptionOverview } from '@cosmospos/types';
import { useSession } from '../../../../components/session/session-provider';
import { Alert } from '../../../../components/ui/alert';
import { Badge } from '../../../../components/ui/badge';
import { Button } from '../../../../components/ui/button';
import { DataTable, Segmented } from '../../../../components/ui/data';
import { FormField, Textarea } from '../../../../components/ui/form';
import {
  ErrorState,
  ForbiddenState,
  LoadingRows,
  PageHeader,
} from '../../../../components/ui/layout';
import { ConfirmDialog, Modal, useToast } from '../../../../components/ui/overlay';
import { api } from '../../../../lib/auth-client';
import {
  BILLING_CYCLE_LABELS,
  formatDate,
  INVOICE_METHOD_LABELS,
  INVOICE_STATUS_LABELS,
  INVOICE_STATUS_TONES,
  LIMIT_LABELS,
  MODULE_LABELS,
  REQUEST_STATUS_LABELS,
  SUBSCRIPTION_STATUS_LABELS,
  SUBSCRIPTION_STATUS_TONES,
} from '../../../../lib/billing';
import { formatMoney } from '../../../../lib/money';
import { errorMessage, useApi } from '../../../../lib/use-api';

type Cycle = 'monthly' | 'yearly';
const PLAN_MODULES = Object.keys(MODULE_LABELS);

function Usage({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  const pct = limit ? Math.min(100, (used / limit) * 100) : 0;
  const tone = limit !== null && used >= limit ? 'var(--orb-danger)' : 'var(--orb-series-1)';
  return (
    <div>
      <div className="mb-1 flex justify-between text-sm">
        <span>{label}</span>
        <span className="tabular-nums text-muted">
          {used} / {limit === null ? 'sınırsız' : limit}
        </span>
      </div>
      <div
        className="h-2 rounded-full bg-surface-muted"
        role="meter"
        aria-label={label}
        aria-valuenow={used}
        aria-valuemin={0}
        aria-valuemax={limit ?? undefined}
      >
        {limit !== null ? (
          <div className="h-2 rounded-full" style={{ width: `${pct}%`, background: tone }} />
        ) : null}
      </div>
    </div>
  );
}

function price(p: PlanView, cycle: Cycle) {
  const v = cycle === 'yearly' ? p.priceYearlyMinor : p.priceMonthlyMinor;
  return v > 0 ? `${formatMoney(v)} / ${cycle === 'yearly' ? 'yıl' : 'ay'}` : 'Fiyat için görüşün';
}

export default function SubscriptionPage() {
  const { can, reload: reloadSession } = useSession();
  const toast = useToast();
  const data = useApi<TenantSubscriptionOverview>(
    can('subscription.view') ? '/subscription' : null,
  );
  const [cycle, setCycle] = useState<Cycle>('monthly');
  const [choice, setChoice] = useState<PlanView | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);
  const manage = can('subscription.manage');

  if (!can('subscription.view')) return <ForbiddenState />;

  const run = async (fn: () => Promise<TenantSubscriptionOverview>, ok: string) => {
    setBusy(true);
    try {
      const next = await fn();
      data.setData(() => next);
      toast.success(ok);
      void reloadSession();
      return true;
    } catch (err) {
      toast.error(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const d = data.data;
  const sub = d?.subscription ?? null;
  const pending = d?.requests.find((r) => r.status === 'pending') ?? null;
  const current = sub ? d?.plans.find((p) => p.id === sub.plan.id) : undefined;

  return (
    <>
      <PageHeader
        title="Abonelik"
        description="Paketiniz, kullanım limitleriniz ve faturalarınız. Paket değişikliği talebiniz CosmosPos ekibi tarafından onaylanır."
      />
      {data.error ? (
        <ErrorState message={data.error.message} onRetry={data.reload} />
      ) : !d ? (
        <LoadingRows rows={8} />
      ) : (
        <div className="space-y-6">
          {pending ? (
            <Alert
              tone="info"
              title={`${pending.plan.name} (${BILLING_CYCLE_LABELS[pending.billingCycle]}) talebiniz inceleniyor`}
            >
              Onaylandığında paketiniz güncellenir ve size bildirim gelir.{' '}
              {manage ? (
                <button
                  type="button"
                  className="cursor-pointer font-medium underline underline-offset-2"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () =>
                        api(`/subscription/change-requests/${pending.id}/cancel`, {
                          method: 'POST',
                        }),
                      'Talep geri çekildi.',
                    )
                  }
                >
                  Talebi geri çek
                </button>
              ) : null}
            </Alert>
          ) : null}

          <div className="grid gap-6 lg:grid-cols-3">
            <section className="rounded-card-lg border border-border bg-surface p-5 lg:col-span-2">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-sm text-muted">Mevcut paket</p>
                  <h2 className="text-2xl font-semibold">{sub?.plan.name ?? 'Abonelik yok'}</h2>
                </div>
                {sub ? (
                  <Badge tone={SUBSCRIPTION_STATUS_TONES[sub.status]} dot>
                    {SUBSCRIPTION_STATUS_LABELS[sub.status]}
                  </Badge>
                ) : null}
              </div>
              {sub ? (
                <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-3">
                  <div>
                    <dt className="text-muted">Ödeme dönemi</dt>
                    <dd className="font-medium">{BILLING_CYCLE_LABELS[sub.billingCycle]}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">
                      {sub.status === 'trialing' ? 'Deneme bitişi' : 'Dönem sonu'}
                    </dt>
                    <dd className="font-medium">
                      {formatDate(
                        sub.status === 'trialing' ? sub.trialEndsAt : sub.currentPeriodEnd,
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted">Ücret</dt>
                    <dd className="font-medium">
                      {current ? price(current, sub.billingCycle) : '—'}
                    </dd>
                  </div>
                </dl>
              ) : null}
              {sub && manage && ['trialing', 'active', 'past_due'].includes(sub.status) ? (
                <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-border pt-4 text-sm">
                  {sub.cancelAtPeriodEnd ? (
                    <>
                      <span className="text-muted">
                        Abonelik {formatDate(sub.currentPeriodEnd)} tarihinde sona erecek.
                      </span>
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={busy}
                        onClick={() =>
                          void run(
                            () =>
                              api('/subscription/renewal', {
                                method: 'POST',
                                body: { cancelAtPeriodEnd: false },
                              }),
                            'Yenileme yeniden açıldı.',
                          )
                        }
                      >
                        Yenilemeyi aç
                      </Button>
                    </>
                  ) : (
                    <Button size="sm" variant="ghost" onClick={() => setConfirmStop(true)}>
                      Dönem sonunda yenilemeyi durdur
                    </Button>
                  )}
                </div>
              ) : null}
            </section>
            <section className="rounded-card-lg border border-border bg-surface p-5">
              <h2 className="mb-4 font-semibold">Kullanım</h2>
              <div className="space-y-4">
                <Usage label={LIMIT_LABELS['limit.branches']!} {...d.usage.branches} />
                <Usage label={LIMIT_LABELS['limit.users']!} {...d.usage.users} />
                <Usage label={LIMIT_LABELS['limit.tables']!} {...d.usage.tables} />
              </div>
            </section>
          </div>

          <section>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Paketler</h2>
              <Segmented
                label="Ödeme dönemi"
                value={cycle}
                onChange={setCycle}
                options={[
                  { value: 'monthly', label: 'Aylık' },
                  { value: 'yearly', label: 'Yıllık' },
                ]}
              />
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              {d.plans.map((p) => {
                const isCurrent = sub?.plan.id === p.id && sub.billingCycle === cycle;
                const f = (k: string) => p.features.find((x) => x.key === k);
                const lim = (k: string) => {
                  const x = f(k);
                  return !x || !x.enabled
                    ? '—'
                    : x.limitValue === null
                      ? 'Sınırsız'
                      : String(x.limitValue);
                };
                return (
                  <article
                    key={p.id}
                    className={`flex flex-col rounded-card-lg border bg-surface p-5 ${sub?.plan.id === p.id ? 'border-primary ring-2 ring-primary/20' : 'border-border'}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-lg font-semibold">{p.name}</h3>
                      {sub?.plan.id === p.id ? <Badge tone="primary">Mevcut</Badge> : null}
                    </div>
                    <p className="mt-1 text-xl font-semibold">{price(p, cycle)}</p>
                    {p.description ? (
                      <p className="mt-2 text-sm text-muted">{p.description}</p>
                    ) : null}
                    <dl className="mt-4 grid grid-cols-3 gap-2 text-center text-sm">
                      {(['limit.branches', 'limit.users', 'limit.tables'] as const).map((k) => (
                        <div key={k} className="rounded-lg bg-surface-muted px-2 py-2">
                          <dt className="text-xs text-muted">{LIMIT_LABELS[k]}</dt>
                          <dd className="font-semibold">{lim(k)}</dd>
                        </div>
                      ))}
                    </dl>
                    <ul className="mt-4 flex-1 space-y-2 text-sm">
                      {PLAN_MODULES.map((m) => {
                        const on = !!f(m)?.enabled;
                        return (
                          <li
                            key={m}
                            className={`flex items-center gap-2 ${on ? '' : 'text-muted'}`}
                          >
                            {on ? (
                              <Check className="size-4 text-success" aria-hidden />
                            ) : (
                              <Minus className="size-4" aria-hidden />
                            )}
                            <span>{MODULE_LABELS[m]}</span>
                            <span className="sr-only">{on ? 'dahil' : 'dahil değil'}</span>
                          </li>
                        );
                      })}
                    </ul>
                    {manage ? (
                      <Button
                        className="mt-5"
                        variant={isCurrent ? 'secondary' : 'primary'}
                        disabled={isCurrent || !!pending}
                        icon={<Send className="size-4" aria-hidden />}
                        onClick={() => {
                          setNote('');
                          setChoice(p);
                        }}
                      >
                        {isCurrent ? 'Kullandığınız paket' : 'Bu pakete geçmek istiyorum'}
                      </Button>
                    ) : null}
                  </article>
                );
              })}
            </div>
          </section>

          <section className="rounded-card-lg border border-border bg-surface">
            <h2 className="flex items-center gap-2 px-5 pt-5 font-semibold">
              <CreditCard className="size-5 text-primary" aria-hidden /> Faturalar
            </h2>
            {d.invoices.length === 0 ? (
              <p className="px-5 pb-5 pt-2 text-sm text-muted">Henüz fatura yok.</p>
            ) : (
              <DataTable
                caption="Abonelik faturaları"
                rows={d.invoices}
                rowKey={(i) => i.id}
                columns={[
                  {
                    key: 'no',
                    header: 'Fatura no',
                    cell: (i) => <span className="font-medium">{i.number}</span>,
                  },
                  {
                    key: 'period',
                    header: 'Dönem',
                    hideOnMobile: true,
                    cell: (i) => `${formatDate(i.periodStart)} – ${formatDate(i.periodEnd)}`,
                  },
                  {
                    key: 'status',
                    header: 'Durum',
                    cell: (i) => (
                      <Badge tone={INVOICE_STATUS_TONES[i.status]}>
                        {INVOICE_STATUS_LABELS[i.status]}
                      </Badge>
                    ),
                  },
                  {
                    key: 'paid',
                    header: 'Ödeme',
                    hideOnMobile: true,
                    cell: (i) =>
                      i.paidAt
                        ? `${formatDate(i.paidAt)} · ${INVOICE_METHOD_LABELS[i.paymentMethod ?? ''] ?? i.paymentMethod ?? ''}`
                        : i.dueAt
                          ? `Son gün ${formatDate(i.dueAt)}`
                          : '—',
                  },
                  {
                    key: 'total',
                    header: 'Tutar',
                    numeric: true,
                    cell: (i) => <span className="font-semibold">{formatMoney(i.totalMinor)}</span>,
                  },
                ]}
              />
            )}
            <p className="border-t border-border px-5 py-3 text-xs text-muted">
              Online abonelik ödemesi henüz açık değil (entegrasyon bekliyor). Faturalar havale/EFT
              ile ödenir ve ödeme CosmosPos ekibince kaydedilir.
            </p>
          </section>

          {d.requests.length ? (
            <section className="rounded-card-lg border border-border bg-surface p-5">
              <h2 className="mb-3 font-semibold">Paket değişikliği talepleri</h2>
              <ul className="divide-y divide-border text-sm">
                {d.requests.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      {r.plan.name} · {BILLING_CYCLE_LABELS[r.billingCycle]}
                      <span className="text-muted">
                        {' '}
                        · {formatDate(r.createdAt)}
                        {r.requestedBy ? ` · ${r.requestedBy}` : ''}
                      </span>
                      {r.decisionNote ? (
                        <span className="block text-xs text-muted">Not: {r.decisionNote}</span>
                      ) : null}
                    </span>
                    <Badge
                      tone={
                        r.status === 'approved'
                          ? 'success'
                          : r.status === 'pending'
                            ? 'info'
                            : 'neutral'
                      }
                    >
                      {REQUEST_STATUS_LABELS[r.status]}
                    </Badge>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      )}

      <Modal
        open={choice !== null}
        onClose={() => setChoice(null)}
        title={`${choice?.name ?? ''} paketine geçiş talebi`}
        description={`${BILLING_CYCLE_LABELS[cycle]} ödeme · ${choice ? price(choice, cycle) : ''}. Ödeme alınmaz; talebiniz ekibimize iletilir.`}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setChoice(null)}>
              Vazgeç
            </Button>
            <Button
              loading={busy}
              onClick={async () => {
                if (!choice) return;
                const ok = await run(
                  () =>
                    api('/subscription/change-requests', {
                      method: 'POST',
                      body: { planId: choice.id, billingCycle: cycle, note: note || null },
                    }),
                  'Talebiniz iletildi.',
                );
                if (ok) setChoice(null);
              }}
            >
              Talebi gönder
            </Button>
          </div>
        }
      >
        <FormField label="Not" optional>
          <Textarea
            rows={3}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="ör. Yeni şube açıyoruz"
          />
        </FormField>
      </Modal>

      <ConfirmDialog
        open={confirmStop}
        onClose={() => setConfirmStop(false)}
        title="Yenileme durdurulsun mu?"
        description={`Aboneliğiniz ${formatDate(sub?.currentPeriodEnd ?? null)} tarihine kadar devam eder, sonra sona erer. Bu tarihe kadar fikrinizi değiştirebilirsiniz.`}
        confirmLabel="Yenilemeyi durdur"
        loading={busy}
        onConfirm={async () => {
          const ok = await run(
            () =>
              api('/subscription/renewal', { method: 'POST', body: { cancelAtPeriodEnd: true } }),
            'Yenileme durduruldu.',
          );
          if (ok) setConfirmStop(false);
        }}
      />
    </>
  );
}
