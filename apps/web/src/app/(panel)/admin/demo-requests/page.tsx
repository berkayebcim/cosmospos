'use client';

import { Inbox } from 'lucide-react';
import { useState } from 'react';
import type { DemoRequestStatus, DemoRequestView, Paginated } from '@cosmospos/types';
import { useSession } from '../../../../components/session/session-provider';
import { Badge } from '../../../../components/ui/badge';
import { DataTable, Pagination, Segmented } from '../../../../components/ui/data';
import { Select } from '../../../../components/ui/form';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingRows,
  PageHeader,
} from '../../../../components/ui/layout';
import { useToast } from '../../../../components/ui/overlay';
import { api } from '../../../../lib/auth-client';
import { errorMessage, qs, useApi } from '../../../../lib/use-api';

const STATUS: Record<
  DemoRequestStatus,
  { label: string; tone: 'warning' | 'info' | 'success' | 'neutral' }
> = {
  new: { label: 'Yeni', tone: 'warning' },
  contacted: { label: 'İletişime geçildi', tone: 'info' },
  qualified: { label: 'Uygun', tone: 'success' },
  closed: { label: 'Kapandı', tone: 'neutral' },
};

export default function DemoRequestsPage() {
  const { can } = useSession();
  const toast = useToast();
  const [status, setStatus] = useState<'' | DemoRequestStatus>('new');
  const [page, setPage] = useState(1);
  const list = useApi<Paginated<DemoRequestView>>(
    can('platform.tenants.manage')
      ? `/platform/demo-requests${qs({ status: status || undefined, page })}`
      : null,
  );
  if (!can('platform.tenants.manage')) return <ForbiddenState />;

  const change = async (d: DemoRequestView, next: DemoRequestStatus) => {
    try {
      await api(`/platform/demo-requests/${d.id}`, { method: 'PATCH', body: { status: next } });
      toast.success('Durum güncellendi.');
      void list.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <>
      <PageHeader
        title="Demo talepleri"
        description="Tanıtım sitesindeki formdan gelen talepler. E-posta bildirimi, e-posta sağlayıcısı seçildiğinde açılır; yeni talepler şimdilik panel bildirimi olarak gelir."
      />
      <div className="mb-5">
        <Segmented
          label="Durum"
          value={status}
          onChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
          options={[
            { value: 'new', label: 'Yeni' },
            { value: 'contacted', label: 'İletişimde' },
            { value: 'qualified', label: 'Uygun' },
            { value: 'closed', label: 'Kapandı' },
            { value: '', label: 'Tümü' },
          ]}
        />
      </div>
      <div className="rounded-card-lg border border-border bg-surface">
        {list.error ? (
          <ErrorState message={list.error.message} onRetry={list.reload} />
        ) : !list.data ? (
          <div className="px-6 py-4">
            <LoadingRows rows={5} />
          </div>
        ) : list.data.items.length === 0 ? (
          <EmptyState
            icon={Inbox}
            title="Talep yok"
            description="Bu durumda bekleyen demo talebi bulunmuyor."
          />
        ) : (
          <>
            <DataTable<DemoRequestView>
              caption="Demo talepleri"
              rows={list.data.items}
              rowKey={(d) => d.id}
              columns={[
                {
                  key: 'company',
                  header: 'İşletme',
                  cell: (d) => (
                    <div>
                      <div className="font-medium">{d.companyName}</div>
                      <div className="text-xs text-muted">
                        {d.fullName}
                        {d.branchCount ? ` · ${d.branchCount} şube` : ''}
                      </div>
                      {d.message ? <p className="mt-1 max-w-md text-xs">{d.message}</p> : null}
                    </div>
                  ),
                },
                {
                  key: 'contact',
                  header: 'İletişim',
                  cell: (d) => (
                    <div className="text-sm">
                      <a href={`mailto:${d.email}`} className="text-primary hover:underline">
                        {d.email}
                      </a>
                      {d.phone ? (
                        <div>
                          <a href={`tel:${d.phone.replace(/\s/g, '')}`} className="hover:underline">
                            {d.phone}
                          </a>
                        </div>
                      ) : null}
                    </div>
                  ),
                },
                {
                  key: 'date',
                  header: 'Tarih',
                  hideOnMobile: true,
                  cell: (d) => new Date(d.createdAt).toLocaleString('tr-TR'),
                },
                {
                  key: 'status',
                  header: 'Durum',
                  cell: (d) => (
                    <div className="flex items-center gap-2">
                      <Badge tone={STATUS[d.status].tone}>{STATUS[d.status].label}</Badge>
                      <Select
                        aria-label={`${d.companyName} durumunu değiştir`}
                        value={d.status}
                        onChange={(e) => void change(d, e.target.value as DemoRequestStatus)}
                        className="w-44!"
                      >
                        {Object.entries(STATUS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v.label}
                          </option>
                        ))}
                      </Select>
                    </div>
                  ),
                },
              ]}
            />
            <Pagination
              page={list.data.page}
              pageSize={list.data.pageSize}
              total={list.data.total}
              onPage={setPage}
            />
          </>
        )}
      </div>
    </>
  );
}
