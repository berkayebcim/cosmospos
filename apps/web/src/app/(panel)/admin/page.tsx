'use client';

import {
  ArrowRight,
  Building2,
  Clock,
  FileText,
  Inbox,
  PauseCircle,
  Store,
  TrendingUp,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import type {
  Paginated,
  PlatformBillingSummary,
  PlatformMetrics,
  PlatformTenantSummary,
  SupportAccessView,
} from '@cosmospos/types';
import { useSession } from '../../../components/session/session-provider';
import { Badge, StatusPill } from '../../../components/ui/badge';
import { BarChart } from '../../../components/ui/chart';
import {
  ErrorState,
  ForbiddenState,
  LoadingRows,
  PageHeader,
  Skeleton,
  StatCard,
} from '../../../components/ui/layout';
import { formatDate, formatMonth, formatNumber } from '../../../lib/format';
import { formatMoney } from '../../../lib/money';
import { SUPPORT_STATE } from '../../../lib/support';
import { useApi } from '../../../lib/use-api';

export default function PlatformOverviewPage() {
  const { me, can } = useSession();
  const metrics = useApi<PlatformMetrics>(
    can('platform.metrics.view') ? '/platform/metrics' : null,
  );
  const recent = useApi<Paginated<PlatformTenantSummary>>(
    can('platform.tenants.manage') ? '/platform/tenants?pageSize=6' : null,
  );
  const billing = useApi<PlatformBillingSummary>(
    can('platform.metrics.view') ? '/platform/billing/summary' : null,
  );
  const support = useApi<SupportAccessView[]>(
    can('platform.support_access') ? '/platform/support-access' : null,
  );
  if (!can('platform.metrics.view')) return <ForbiddenState />;
  const m = metrics.data;
  const openSupport =
    support.data?.filter((s) => s.state === 'requested' || s.state === 'active') ?? [];

  return (
    <>
      <PageHeader
        title={`Merhaba, ${me?.user.fullName.split(' ')[0] ?? ''}`}
        description="Platformdaki restoranların ve aboneliklerin genel durumu."
      />
      {metrics.error ? (
        <ErrorState message={metrics.error.message} onRetry={metrics.reload} />
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Toplam restoran"
              icon={Building2}
              loading={!m}
              value={m ? formatNumber(m.tenants.total) : ''}
              hint={m ? `${m.tenants.active} aktif · ${m.tenants.trial} denemede` : undefined}
            />
            <StatCard
              label="Deneme süresi 7 gün içinde bitecek"
              icon={Clock}
              tone="warning"
              loading={!m}
              value={m ? formatNumber(m.trialsEndingIn7Days) : ''}
            />
            <StatCard
              label="Askıdaki restoran"
              icon={PauseCircle}
              tone="danger"
              loading={!m}
              value={m ? formatNumber(m.tenants.suspended) : ''}
              hint={m ? `${m.tenants.inactive} pasif` : undefined}
            />
            <StatCard
              label="Şube / kullanıcı"
              icon={Store}
              tone="info"
              loading={!m}
              value={m ? `${formatNumber(m.branches)} / ${formatNumber(m.users)}` : ''}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Aylık tekrarlayan gelir (MRR)"
              icon={TrendingUp}
              tone="success"
              loading={!billing.data}
              value={billing.data ? formatMoney(billing.data.mrrMinor) : ''}
              hint={
                billing.data
                  ? `Yıllık ${formatMoney(billing.data.arrMinor)} · demo hesaplar hariç`
                  : undefined
              }
            />
            <StatCard
              label="Bekleyen paket talebi"
              icon={Inbox}
              tone="info"
              loading={!billing.data}
              value={billing.data ? formatNumber(billing.data.pendingRequests) : ''}
            />
            <StatCard
              label="Ödenmemiş fatura"
              icon={FileText}
              tone="warning"
              loading={!billing.data}
              value={billing.data ? formatNumber(billing.data.openInvoices.count) : ''}
              hint={billing.data ? formatMoney(billing.data.openInvoices.totalMinor) : undefined}
            />
            <StatCard
              label="Son 30 günde tahsil edilen"
              icon={TrendingUp}
              loading={!billing.data}
              value={billing.data ? formatMoney(billing.data.paidLast30DaysMinor) : ''}
              hint={
                billing.data
                  ? billing.data.byPlan.map((p) => `${p.name} ${p.count}`).join(' · ') || undefined
                  : undefined
              }
            />
          </div>
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
            <section className="rounded-card-lg border border-border bg-surface p-6 shadow-card">
              <h2 className="font-semibold">Yeni restoranlar</h2>
              <p className="mb-5 text-xs text-muted">Son 12 ay, aylık kayıt sayısı</p>
              {m ? (
                <BarChart
                  label="Aylara göre yeni restoran sayısı"
                  data={m.newTenantsByMonth.map((x) => ({
                    label: formatMonth(x.month),
                    value: x.count,
                  }))}
                  unit=" restoran"
                />
              ) : (
                <Skeleton className="h-44 w-full" />
              )}
            </section>
            <section className="rounded-card-lg border border-border bg-surface shadow-card">
              <header className="flex items-center justify-between border-b border-border px-6 py-4">
                <h2 className="font-semibold">Son eklenen restoranlar</h2>
                <Link
                  href="/admin/tenants"
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                >
                  Tümü <ArrowRight className="size-3.5" aria-hidden />
                </Link>
              </header>
              {!recent.data ? (
                <div className="px-6 py-4">
                  <LoadingRows rows={4} />
                </div>
              ) : (
                <ul className="divide-y divide-border">
                  {recent.data.items.map((t) => (
                    <li key={t.id}>
                      <Link
                        href={`/admin/tenants/${t.id}`}
                        className="flex items-center gap-3 px-6 py-3 transition hover:bg-surface-muted/50 focus-visible:outline-2 focus-visible:outline-primary"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{t.name}</span>
                          <span className="block text-xs text-muted">
                            {formatDate(t.createdAt)}
                          </span>
                        </span>
                        <StatusPill status={t.status} />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
          {openSupport.length ? (
            <section className="rounded-card-lg border border-border bg-surface shadow-card">
              <header className="flex items-center justify-between border-b border-border px-6 py-4">
                <h2 className="flex items-center gap-2 font-semibold">
                  <Users className="size-4 text-muted" aria-hidden /> Açık destek erişimleri
                </h2>
                <Link
                  href="/admin/support-access"
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Yönet
                </Link>
              </header>
              <ul className="divide-y divide-border">
                {openSupport.slice(0, 5).map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center gap-3 px-6 py-3 text-sm">
                    <Badge tone={SUPPORT_STATE[s.state].tone} dot>
                      {SUPPORT_STATE[s.state].label}
                    </Badge>
                    <Link
                      href={`/admin/tenants/${s.tenantId}`}
                      className="font-medium hover:underline"
                    >
                      {s.tenantName}
                    </Link>
                    <span className="min-w-0 flex-1 truncate text-muted">{s.reason}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      )}
    </>
  );
}
