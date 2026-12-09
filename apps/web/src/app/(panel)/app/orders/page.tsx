'use client';

import { ClipboardList } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { OrderSummary, Paginated } from '@cosmospos/types';
import { OrderDrawer } from '../../../../components/orders/order-drawer';
import { useBranches } from '../../../../components/shell/branch-context';
import { useSession } from '../../../../components/session/session-provider';
import { Badge } from '../../../../components/ui/badge';
import { DataTable, Pagination } from '../../../../components/ui/data';
import { Select } from '../../../../components/ui/form';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingRows,
  PageHeader,
} from '../../../../components/ui/layout';
import {
  ORDER_SOURCE_LABELS,
  ORDER_STATUS_LABELS,
  ORDER_STATUS_TONES,
} from '../../../../lib/menu-labels';
import { formatMoney } from '../../../../lib/money';
import { qs, useApi } from '../../../../lib/use-api';

type Tab = 'active' | 'pending_acceptance' | 'ready' | 'closed' | 'all';
type ListResponse = Paginated<OrderSummary> & { counts: Record<string, number> };

const TABS: { key: Tab; label: string }[] = [
  { key: 'active', label: 'Aktif' },
  { key: 'pending_acceptance', label: 'Onay bekleyen' },
  { key: 'ready', label: 'Hazır' },
  { key: 'closed', label: 'Kapanan' },
  { key: 'all', label: 'Tümü' },
];

function since(iso: string, now: number): string {
  const min = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (min < 1) return 'şimdi';
  if (min < 60) return `${min} dk`;
  const h = Math.floor(min / 60);
  return h < 24 ? `${h} sa ${min % 60} dk` : new Date(iso).toLocaleDateString('tr-TR');
}

export default function OrdersPage() {
  const { can } = useSession();
  const { branches, selected, select } = useBranches();
  const branchId = selected !== 'all' ? selected : (branches[0]?.id ?? null);
  const [tab, setTab] = useState<Tab>('active');
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const list = useApi<ListResponse>(
    can('order.view') && branchId
      ? `/branches/${branchId}/orders${qs({ status: tab, page, pageSize: 25 })}`
      : null,
  );
  const { reload } = list;

  // Live view: refresh every 15 s while the tab is visible (WebSocket push comes with realtime, phase 11).
  useEffect(() => {
    const id = setInterval(() => {
      setNow(Date.now());
      if (document.visibilityState === 'visible') void reload();
    }, 15_000);
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      setNow(Date.now());
      void reload();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [reload]);

  if (!can('order.view')) return <ForbiddenState />;
  const counts = list.data?.counts ?? {};

  return (
    <>
      <PageHeader
        title="Siparişler"
        description="QR, garson ve kasa siparişleri. Liste 15 saniyede bir yenilenir."
        actions={
          branches.length > 1 ? (
            <Select
              aria-label="Şube"
              value={branchId ?? ''}
              onChange={(e) => select(e.target.value)}
              className="w-52"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          ) : null
        }
      />

      <div
        role="tablist"
        aria-label="Sipariş durumu"
        className="mb-5 flex gap-1 overflow-x-auto border-b border-border [scrollbar-width:none]"
      >
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            type="button"
            aria-selected={tab === t.key}
            onClick={() => {
              setTab(t.key);
              setPage(1);
            }}
            className={`-mb-px inline-flex h-11 shrink-0 cursor-pointer items-center gap-2 border-b-2 px-3 text-sm font-medium transition ${
              tab === t.key
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted hover:text-foreground'
            }`}
          >
            {t.label}
            {counts[t.key] ? (
              <span
                className={`rounded-full px-1.5 text-xs tabular-nums ${
                  t.key === 'pending_acceptance'
                    ? 'bg-warning/20 text-warning'
                    : 'bg-surface-muted text-muted'
                }`}
              >
                {counts[t.key]}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      <div className="rounded-card-lg border border-border bg-surface">
        {!branchId ? (
          <EmptyState icon={ClipboardList} title="Şube yok" />
        ) : list.error ? (
          <ErrorState message={list.error.message} onRetry={list.reload} />
        ) : !list.data ? (
          <div className="px-6 py-4">
            <LoadingRows rows={8} />
          </div>
        ) : list.data.items.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title={tab === 'active' ? 'Aktif sipariş yok' : 'Sipariş yok'}
            description={
              tab === 'active'
                ? 'Müşteriler QR menüden veya garsonlar sipariş verdiğinde burada görünür.'
                : 'Bu filtreye uyan sipariş bulunmuyor.'
            }
          />
        ) : (
          <>
            <DataTable<OrderSummary>
              caption="Siparişler"
              rows={list.data.items}
              rowKey={(o) => o.id}
              onRowClick={(o) => setOpenId(o.id)}
              columns={[
                {
                  key: 'no',
                  header: 'Sipariş',
                  cell: (o) => (
                    <div>
                      <div className="font-semibold tabular-nums">#{o.orderNumber}</div>
                      <div className="text-xs text-muted">
                        {o.table ? `Masa ${o.table.number}` : 'Masasız'}
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'source',
                  header: 'Kaynak',
                  cell: (o) => ORDER_SOURCE_LABELS[o.source],
                  hideOnMobile: true,
                },
                {
                  key: 'items',
                  header: 'Ürün',
                  cell: (o) => `${o.itemCount} kalem`,
                  hideOnMobile: true,
                },
                {
                  key: 'status',
                  header: 'Durum',
                  cell: (o) => (
                    <Badge tone={ORDER_STATUS_TONES[o.status]}>
                      {ORDER_STATUS_LABELS[o.status]}
                    </Badge>
                  ),
                },
                { key: 'time', header: 'Süre', cell: (o) => since(o.placedAt ?? o.createdAt, now) },
                {
                  key: 'total',
                  header: 'Tutar',
                  numeric: true,
                  cell: (o) => (
                    <span className="font-medium tabular-nums">
                      {formatMoney(o.totalMinor, o.currency)}
                    </span>
                  ),
                },
              ]}
            />
            <div className="border-t border-border px-4 py-3">
              <Pagination page={page} pageSize={25} total={list.data.total} onPage={setPage} />
            </div>
          </>
        )}
      </div>

      {openId ? (
        <OrderDrawer
          orderId={openId}
          onClose={() => setOpenId(null)}
          onChanged={() => void list.reload()}
        />
      ) : null}
    </>
  );
}
