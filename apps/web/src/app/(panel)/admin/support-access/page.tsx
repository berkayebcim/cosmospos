'use client';

import { LifeBuoy } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import type { SupportAccessView } from '@cosmospos/types';
import { useSession } from '../../../../components/session/session-provider';
import { Badge } from '../../../../components/ui/badge';
import { Button } from '../../../../components/ui/button';
import { DataTable, FilterBar, Segmented, type Column } from '../../../../components/ui/data';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingRows,
  PageHeader,
} from '../../../../components/ui/layout';
import { ConfirmDialog, useToast } from '../../../../components/ui/overlay';
import { api } from '../../../../lib/auth-client';
import { formatDateTimeShort, formatRelative } from '../../../../lib/format';
import { SUPPORT_STATE } from '../../../../lib/support';
import { errorMessage, useApi } from '../../../../lib/use-api';

type Filter = 'open' | 'all';

export default function PlatformSupportAccessPage() {
  const { can } = useSession();
  const toast = useToast();
  const list = useApi<SupportAccessView[]>(
    can('platform.support_access') ? '/platform/support-access' : null,
  );
  const [filter, setFilter] = useState<Filter>('open');
  const [ending, setEnding] = useState<SupportAccessView | null>(null);
  const [busy, setBusy] = useState(false);
  if (!can('platform.support_access')) return <ForbiddenState />;
  const rows = (list.data ?? []).filter(
    (g) => filter === 'all' || g.state === 'requested' || g.state === 'active',
  );

  const end = async () => {
    if (!ending) return;
    setBusy(true);
    try {
      await api(`/platform/support-access/${ending.id}/cancel`, { method: 'POST' });
      toast.success(ending.state === 'active' ? 'Erişim sonlandırıldı.' : 'Talep iptal edildi.');
      setEnding(null);
      await list.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<SupportAccessView>[] = [
    {
      key: 'tenant',
      header: 'Restoran',
      cell: (g) => (
        <Link
          href={`/admin/tenants/${g.tenantId}`}
          className="font-medium hover:underline"
          onClick={(e) => e.stopPropagation()}
        >
          {g.tenantName}
        </Link>
      ),
    },
    {
      key: 'state',
      header: 'Durum',
      cell: (g) => (
        <Badge tone={SUPPORT_STATE[g.state].tone} dot>
          {SUPPORT_STATE[g.state].label}
        </Badge>
      ),
    },
    {
      key: 'reason',
      header: 'Gerekçe',
      hideOnMobile: true,
      cell: (g) => <span className="line-clamp-2 max-w-md text-muted">{g.reason}</span>,
    },
    {
      key: 'time',
      header: 'Süre',
      cell: (g) =>
        g.state === 'active' && g.expiresAt ? (
          <span className="tabular-nums">Bitiş {formatDateTimeShort(g.expiresAt)}</span>
        ) : (
          <span className="tabular-nums text-muted">
            {g.durationHours} saat · {formatRelative(g.createdAt)}
          </span>
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Destek erişimi"
        description="Restoran verilerine erişim yalnızca işletmenin onayıyla, süreli ve salt okunurdur. Talepler restoran detay sayfasından oluşturulur."
      />
      <div className="rounded-card-lg border border-border bg-surface shadow-card">
        <FilterBar>
          <Segmented<Filter>
            label="Gösterilecek talepler"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'open', label: 'Açık' },
              { value: 'all', label: 'Tümü' },
            ]}
          />
        </FilterBar>
        {list.error ? (
          <ErrorState message={list.error.message} onRetry={list.reload} />
        ) : !list.data ? (
          <div className="px-6 py-4">
            <LoadingRows rows={4} />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            icon={LifeBuoy}
            title={filter === 'open' ? 'Açık talep yok' : 'Henüz talep yok'}
          />
        ) : (
          <DataTable
            caption="Destek erişim talepleri"
            columns={columns}
            rows={rows}
            rowKey={(g) => g.id}
            rowActions={(g) =>
              g.state === 'requested' || g.state === 'active' ? (
                <Button size="sm" variant="secondary" onClick={() => setEnding(g)}>
                  {g.state === 'active' ? 'Sonlandır' : 'İptal et'}
                </Button>
              ) : null
            }
          />
        )}
      </div>
      <ConfirmDialog
        open={ending !== null}
        onClose={() => setEnding(null)}
        onConfirm={() => void end()}
        loading={busy}
        title={ending?.state === 'active' ? 'Erişim sonlandırılsın mı?' : 'Talep iptal edilsin mi?'}
        confirmLabel={ending?.state === 'active' ? 'Sonlandır' : 'İptal et'}
        description={`${ending?.tenantName ?? ''} için destek erişimi kapanır.`}
      />
    </>
  );
}
