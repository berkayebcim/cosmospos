'use client';

import { CreditCard } from 'lucide-react';
import { useState } from 'react';
import type { PlatformSubscriptionRow } from '@cosmospos/types';
import { SubscriptionDrawer } from '../../../../components/admin/subscription-drawer';
import { useSession } from '../../../../components/session/session-provider';
import { Badge } from '../../../../components/ui/badge';
import { Button } from '../../../../components/ui/button';
import { DataTable, SearchInput, Segmented } from '../../../../components/ui/data';
import { Select } from '../../../../components/ui/form';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingRows,
  PageHeader,
} from '../../../../components/ui/layout';
import {
  BILLING_CYCLE_LABELS,
  formatDate,
  SUBSCRIPTION_STATUS_LABELS,
  SUBSCRIPTION_STATUS_TONES,
} from '../../../../lib/billing';
import { formatMoney } from '../../../../lib/money';
import { qs, useApi } from '../../../../lib/use-api';

export default function PlatformSubscriptionsPage() {
  const { can } = useSession();
  const [status, setStatus] = useState('');
  const [view, setView] = useState<'all' | 'pending'>('all');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const list = useApi<PlatformSubscriptionRow[]>(
    can('platform.subscriptions.manage')
      ? `/platform/subscriptions${qs({ status: status || undefined, pending: view === 'pending' || undefined, search: search || undefined })}`
      : null,
  );
  if (!can('platform.subscriptions.manage')) return <ForbiddenState />;

  return (
    <>
      <PageHeader
        title="Abonelikler"
        description="Restoranların paketleri, deneme ve dönem bitişleri, paket değişikliği talepleri ve faturalar. Ödemeler havale/EFT ile alınıp elle kaydedilir (online tahsilat entegrasyon bekliyor)."
      />
      <div className="mb-5 flex flex-wrap items-center gap-3" role="group" aria-label="Filtreler">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Restoran ara…"
          className="w-64"
        />
        <Select
          aria-label="Durum"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="w-48!"
        >
          <option value="">Tüm durumlar</option>
          {Object.entries(SUBSCRIPTION_STATUS_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
        <Segmented
          label="Görünüm"
          value={view}
          onChange={setView}
          options={[
            { value: 'all', label: 'Tümü' },
            { value: 'pending', label: 'Bekleyen talepler' },
          ]}
        />
      </div>
      <div className="rounded-card-lg border border-border bg-surface">
        {list.error ? (
          <ErrorState message={list.error.message} onRetry={list.reload} />
        ) : !list.data ? (
          <div className="px-6 py-4">
            <LoadingRows rows={6} />
          </div>
        ) : list.data.length === 0 ? (
          <EmptyState
            icon={CreditCard}
            title="Kayıt yok"
            description="Bu filtreye uyan abonelik bulunamadı."
          />
        ) : (
          <DataTable<PlatformSubscriptionRow>
            caption="Abonelikler"
            rows={list.data}
            rowKey={(r) => r.tenant.id}
            columns={[
              {
                key: 'tenant',
                header: 'Restoran',
                cell: (r) => (
                  <div>
                    <div className="flex items-center gap-2 font-medium">
                      {r.tenant.name}
                      {r.tenant.isDemo ? <Badge tone="warning">Demo</Badge> : null}
                    </div>
                    <div className="text-xs text-muted">{r.tenant.slug}</div>
                  </div>
                ),
              },
              {
                key: 'plan',
                header: 'Paket',
                cell: (r) => (
                  <div>
                    {r.subscription.plan.name}
                    <span className="text-muted">
                      {' '}
                      · {BILLING_CYCLE_LABELS[r.subscription.billingCycle]}
                    </span>
                    {r.pendingRequest ? (
                      <div className="text-xs text-info">
                        Talep: {r.pendingRequest.plan.name} (
                        {BILLING_CYCLE_LABELS[r.pendingRequest.billingCycle]})
                      </div>
                    ) : null}
                  </div>
                ),
              },
              {
                key: 'status',
                header: 'Durum',
                cell: (r) => (
                  <Badge tone={SUBSCRIPTION_STATUS_TONES[r.subscription.status]} dot>
                    {SUBSCRIPTION_STATUS_LABELS[r.subscription.status]}
                  </Badge>
                ),
              },
              {
                key: 'end',
                header: 'Bitiş',
                hideOnMobile: true,
                cell: (r) =>
                  formatDate(
                    r.subscription.status === 'trialing'
                      ? r.subscription.trialEndsAt
                      : r.subscription.currentPeriodEnd,
                  ),
              },
              {
                key: 'open',
                header: 'Açık fatura',
                numeric: true,
                hideOnMobile: true,
                cell: (r) => r.openInvoices || '—',
              },
              {
                key: 'mrr',
                header: 'MRR',
                numeric: true,
                hideOnMobile: true,
                cell: (r) => formatMoney(r.mrrMinor),
              },
              {
                key: 'act',
                header: '',
                cell: (r) => (
                  <Button
                    size="sm"
                    variant={r.pendingRequest ? 'primary' : 'secondary'}
                    onClick={() => setOpen(r.tenant.id)}
                  >
                    {r.pendingRequest ? 'Talebi incele' : 'Yönet'}
                  </Button>
                ),
              },
            ]}
          />
        )}
      </div>
      <SubscriptionDrawer
        tenantId={open}
        onClose={() => setOpen(null)}
        onChanged={() => void list.reload()}
      />
    </>
  );
}
