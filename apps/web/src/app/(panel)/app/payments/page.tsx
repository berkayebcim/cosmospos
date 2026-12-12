'use client';

import { CreditCard } from 'lucide-react';
import { useState } from 'react';
import type { Paginated, PaymentListItem } from '@cosmospos/types';
import { useBranches } from '../../../../components/shell/branch-context';
import { useSession } from '../../../../components/session/session-provider';
import { Badge } from '../../../../components/ui/badge';
import { DataTable, Pagination } from '../../../../components/ui/data';
import { Input, Select } from '../../../../components/ui/form';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingRows,
  PageHeader,
} from '../../../../components/ui/layout';
import { todayIn } from '../../../../lib/business-date';
import { PAYMENT_METHOD_LABELS, PAYMENT_STATUS_LABELS } from '../../../../lib/menu-labels';
import { formatMoney } from '../../../../lib/money';
import { qs, useApi } from '../../../../lib/use-api';

export default function PaymentsPage() {
  const { can } = useSession();
  const { branches, selected, select } = useBranches();
  const branchId = selected !== 'all' ? selected : (branches[0]?.id ?? null);
  const [date, setDate] = useState(() => todayIn());
  const [page, setPage] = useState(1);
  const list = useApi<Paginated<PaymentListItem>>(
    can('payment.view') && branchId && date
      ? `/branches/${branchId}/payments${qs({ date, page, pageSize: 50 })}`
      : null,
  );

  if (!can('payment.view')) return <ForbiddenState />;

  return (
    <>
      <PageHeader
        title="Ödemeler"
        description="Seçilen gün kasada alınan tahsilatlar ve iadeler. İade, Kasa ekranında ilgili adisyondan yapılır."
        actions={
          <div className="flex flex-wrap gap-2">
            {branches.length > 1 ? (
              <Select
                aria-label="Şube"
                value={branchId ?? ''}
                onChange={(e) => select(e.target.value)}
                className="w-44"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            ) : null}
            <Input
              type="date"
              aria-label="Gün"
              value={date}
              max={todayIn()}
              onChange={(e) => {
                setDate(e.target.value);
                setPage(1);
              }}
              className="w-44"
            />
          </div>
        }
      />
      <div className="rounded-card-lg border border-border bg-surface">
        {list.error ? (
          <ErrorState message={list.error.message} onRetry={list.reload} />
        ) : !list.data ? (
          <div className="px-6 py-4">
            <LoadingRows rows={8} />
          </div>
        ) : list.data.items.length === 0 ? (
          <EmptyState
            icon={CreditCard}
            title="Bu gün ödeme yok"
            description="Kasada tahsilat alındığında burada listelenir."
          />
        ) : (
          <>
            <DataTable<PaymentListItem>
              caption="Ödemeler"
              rows={list.data.items}
              rowKey={(p) => p.id}
              columns={[
                {
                  key: 'time',
                  header: 'Saat',
                  cell: (p) =>
                    p.collectedAt
                      ? new Date(p.collectedAt).toLocaleTimeString('tr-TR', { timeStyle: 'short' })
                      : '—',
                },
                {
                  key: 'check',
                  header: 'Adisyon',
                  cell: (p) => (
                    <div>
                      <div className="font-medium tabular-nums">#{p.check.checkNumber}</div>
                      <div className="text-xs text-muted">
                        {p.check.table ? `Masa ${p.check.table.number}` : 'Masasız'}
                      </div>
                    </div>
                  ),
                },
                { key: 'method', header: 'Yöntem', cell: (p) => PAYMENT_METHOD_LABELS[p.method] },
                {
                  key: 'by',
                  header: 'Alan',
                  cell: (p) => (
                    <div>
                      <div>{p.collectedBy ?? '—'}</div>
                      {p.reference ? <div className="text-xs text-muted">{p.reference}</div> : null}
                    </div>
                  ),
                  hideOnMobile: true,
                },
                {
                  key: 'status',
                  header: 'Durum',
                  cell: (p) => (
                    <Badge
                      tone={
                        p.status === 'succeeded'
                          ? 'success'
                          : p.status === 'refunded' || p.status === 'failed'
                            ? 'danger'
                            : 'warning'
                      }
                    >
                      {PAYMENT_STATUS_LABELS[p.status]}
                    </Badge>
                  ),
                },
                {
                  key: 'amount',
                  header: 'Tutar',
                  numeric: true,
                  cell: (p) => (
                    <div>
                      <div className="font-semibold">{formatMoney(p.amountMinor)}</div>
                      {p.tipMinor ? (
                        <div className="text-xs text-muted">+ bahşiş {formatMoney(p.tipMinor)}</div>
                      ) : null}
                      {p.refundedMinor ? (
                        <div className="text-xs text-danger">
                          − iade {formatMoney(p.refundedMinor)}
                        </div>
                      ) : null}
                    </div>
                  ),
                },
              ]}
            />
            <div className="px-6 py-3">
              <Pagination page={page} pageSize={50} total={list.data.total} onPage={setPage} />
            </div>
          </>
        )}
      </div>
    </>
  );
}
