'use client';

import { FileClock } from 'lucide-react';
import { useState } from 'react';
import type { AuditLogView, Paginated } from '@cosmospos/types';
import { auditActionLabel, auditActionTone, auditSummary } from '../../lib/audit';
import { formatDateTimeShort } from '../../lib/format';
import { useApi } from '../../lib/use-api';
import { Badge } from '../ui/badge';
import { DataTable, Pagination, type Column } from '../ui/data';
import { DescriptionList, EmptyState, ErrorState, LoadingRows } from '../ui/layout';
import { Modal } from '../ui/overlay';

const ACTOR_LABELS: Record<string, string> = {
  user: 'Kullanıcı',
  customer: 'Müşteri',
  system: 'Sistem',
  webhook: 'Dış servis',
};

/**
 * Paginated audit trail. `path` must already contain the filter query string
 * except `page`; the component owns paging.
 */
export function AuditLogList({
  path,
  showTenant = false,
  filters,
}: {
  path: string;
  showTenant?: boolean;
  filters?: React.ReactNode;
}) {
  const [page, setPage] = useState(1);
  const [prevPath, setPrevPath] = useState(path);
  const [open, setOpen] = useState<AuditLogView | null>(null);
  if (prevPath !== path) {
    setPrevPath(path);
    setPage(1);
  }
  const sep = path.includes('?') ? '&' : '?';
  const list = useApi<Paginated<AuditLogView>>(`${path}${sep}page=${page}&pageSize=25`);

  const columns: Column<AuditLogView>[] = [
    {
      key: 'action',
      header: 'İşlem',
      cell: (a) => (
        <span className="min-w-0">
          <Badge tone={auditActionTone(a.action)} dot>
            {auditActionLabel(a.action)}
          </Badge>
          <span className="mt-1 block truncate font-mono text-[11px] text-muted">{a.action}</span>
        </span>
      ),
    },
    ...(showTenant
      ? [
          {
            key: 'tenant',
            header: 'Restoran',
            cell: (a: AuditLogView) =>
              a.tenant?.name ?? <span className="text-muted">Platform</span>,
          },
        ]
      : []),
    { key: 'actor', header: 'Yapan', cell: (a) => ACTOR_LABELS[a.actorType] ?? a.actorType },
    {
      key: 'detail',
      header: 'Ayrıntı',
      hideOnMobile: true,
      cell: (a) => (
        <span className="line-clamp-1 max-w-xs text-xs text-muted">
          {auditSummary(a.after) ?? '—'}
        </span>
      ),
    },
    {
      key: 'ip',
      header: 'IP',
      hideOnMobile: true,
      cell: (a) => <span className="font-mono text-xs">{a.ipAddress ?? '—'}</span>,
    },
    {
      key: 'at',
      header: 'Zaman',
      cell: (a) => (
        <span className="whitespace-nowrap tabular-nums">{formatDateTimeShort(a.createdAt)}</span>
      ),
    },
  ];

  return (
    <div className="rounded-card-lg border border-border bg-surface shadow-card">
      {filters}
      {list.error ? (
        <ErrorState message={list.error.message} onRetry={list.reload} />
      ) : !list.data ? (
        <div className="px-6 py-4">
          <LoadingRows />
        </div>
      ) : list.data.items.length === 0 ? (
        <EmptyState
          icon={FileClock}
          title="Kayıt bulunamadı"
          description="Seçili filtrelere uyan denetim kaydı yok."
        />
      ) : (
        <>
          <DataTable
            caption="Denetim kayıtları"
            columns={columns}
            rows={list.data.items}
            rowKey={(a) => a.id}
            onRowClick={setOpen}
          />
          <Pagination
            page={list.data.page}
            pageSize={list.data.pageSize}
            total={list.data.total}
            onPage={setPage}
          />
        </>
      )}
      {open ? (
        <Modal
          open
          onClose={() => setOpen(null)}
          title={auditActionLabel(open.action)}
          description={formatDateTimeShort(open.createdAt)}
          size="lg"
        >
          <div className="space-y-5">
            <DescriptionList
              items={[
                {
                  term: 'İşlem kodu',
                  value: <span className="font-mono text-xs">{open.action}</span>,
                },
                { term: 'Kayıt türü', value: open.entityType },
                {
                  term: 'Kayıt no',
                  value: open.entityId ? (
                    <span className="font-mono text-xs">{open.entityId}</span>
                  ) : (
                    '—'
                  ),
                },
                { term: 'Yapan', value: ACTOR_LABELS[open.actorType] ?? open.actorType },
                {
                  term: 'Kullanıcı no',
                  value: open.actorUserId ? (
                    <span className="font-mono text-xs">{open.actorUserId}</span>
                  ) : (
                    '—'
                  ),
                },
                { term: 'IP adresi', value: open.ipAddress ?? '—' },
                ...(showTenant
                  ? [{ term: 'Restoran', value: open.tenant?.name ?? 'Platform' }]
                  : []),
              ]}
            />
            {open.before ? <JsonBlock title="Önce" value={open.before} /> : null}
            {open.after ? <JsonBlock title="Sonra" value={open.after} /> : null}
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

function JsonBlock({ title, value }: { title: string; value: unknown }) {
  return (
    <section>
      <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">{title}</h3>
      <pre className="max-h-64 overflow-auto rounded-lg border border-border bg-surface-muted p-3 font-mono text-xs leading-relaxed">
        {JSON.stringify(value, null, 2)}
      </pre>
    </section>
  );
}
