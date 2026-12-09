'use client';

import { ArrowLeft, Receipt as ReceiptIcon, Zap } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { CheckDetail, CheckSummary, Paginated } from '@cosmospos/types';
import { CheckPanel } from '../../../../components/pos/check-panel';
import { TakeOrder } from '../../../../components/service/take-order';
import { useBranches } from '../../../../components/shell/branch-context';
import { useSession } from '../../../../components/session/session-provider';
import { Badge } from '../../../../components/ui/badge';
import { Button } from '../../../../components/ui/button';
import { Pagination, Segmented } from '../../../../components/ui/data';
import { Select } from '../../../../components/ui/form';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingRows,
  PageHeader,
} from '../../../../components/ui/layout';
import { CHECK_STATUS_LABELS } from '../../../../lib/menu-labels';
import { formatMoney } from '../../../../lib/money';
import { qs, useApi } from '../../../../lib/use-api';

function minutesAgo(iso: string, now: number): string {
  const min = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
  return min < 1 ? 'şimdi' : min < 60 ? `${min} dk` : `${Math.floor(min / 60)} sa ${min % 60} dk`;
}

export default function PosPage() {
  const { can } = useSession();
  const { branches, selected, select } = useBranches();
  const branchId = selected !== 'all' ? selected : (branches[0]?.id ?? null);
  const [status, setStatus] = useState<'open' | 'closed'>('open');
  const [page, setPage] = useState(1);
  const [checkId, setCheckId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [quickSale, setQuickSale] = useState(false);

  const list = useApi<Paginated<CheckSummary>>(
    can('check.view') && branchId
      ? `/branches/${branchId}/checks${qs({ status, page, pageSize: 30 })}`
      : null,
  );
  const detail = useApi<CheckDetail>(checkId ? `/checks/${checkId}` : null);
  const { reload } = list;

  useEffect(() => {
    const id = setInterval(() => {
      setNow(Date.now());
      if (document.visibilityState === 'visible') void reload();
    }, 10_000);
    return () => clearInterval(id);
  }, [reload]);
  useEffect(() => setCheckId(null), [branchId]);

  if (!can('check.view')) return <ForbiddenState />;

  const canSell = branchId ? can('order.create', branchId) : false;
  if (quickSale && branchId) {
    return (
      <TakeOrder
        branchId={branchId}
        table={null}
        source="pos"
        onCancel={() => setQuickSale(false)}
        onDone={(order) => {
          setQuickSale(false);
          setStatus('open');
          if (order.checkId) setCheckId(order.checkId);
          void reload();
        }}
      />
    );
  }

  const listView = (
    <div className="space-y-3">
      <Segmented
        label="Adisyon durumu"
        value={status}
        onChange={(v) => {
          setStatus(v);
          setPage(1);
          setCheckId(null);
        }}
        options={[
          { value: 'open', label: 'Açık adisyonlar' },
          { value: 'closed', label: 'Ödenenler' },
        ]}
      />
      {list.error ? (
        <ErrorState message={list.error.message} onRetry={reload} />
      ) : !list.data ? (
        <LoadingRows rows={6} />
      ) : list.data.items.length === 0 ? (
        <div className="rounded-card-lg border border-border bg-surface">
          <EmptyState
            icon={ReceiptIcon}
            title={status === 'open' ? 'Açık adisyon yok' : 'Ödenmiş adisyon yok'}
            description={
              status === 'open'
                ? 'Masalara sipariş girildiğinde adisyonlar burada açılır.'
                : undefined
            }
          />
        </div>
      ) : (
        <>
          <ul className="space-y-2">
            {list.data.items.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => setCheckId(c.id)}
                  aria-current={checkId === c.id}
                  className={`flex w-full cursor-pointer items-center gap-3 rounded-card-lg border p-3 text-left transition hover:bg-surface-muted ${
                    checkId === c.id ? 'border-primary bg-primary/5' : 'border-border bg-surface'
                  }`}
                >
                  <span className="inline-flex size-12 shrink-0 items-center justify-center rounded-xl bg-surface-muted text-lg font-bold tabular-nums">
                    {c.table ? c.table.number : '—'}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">
                      {c.table ? `Masa ${c.table.number}` : (c.label ?? 'Masasız')}{' '}
                      <span className="text-sm font-normal text-muted">#{c.checkNumber}</span>
                    </span>
                    <span className="block text-xs text-muted">
                      {status === 'open'
                        ? minutesAgo(c.openedAt, now)
                        : c.closedAt
                          ? new Date(c.closedAt).toLocaleString('tr-TR', {
                              dateStyle: 'short',
                              timeStyle: 'short',
                            })
                          : ''}
                      {' · '}
                      {c.itemCount} kalem
                      {c.inProgress ? ` · ${c.inProgress} sipariş serviste` : ''}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="block font-semibold tabular-nums">
                      {formatMoney(status === 'open' ? c.remainingMinor : c.totalMinor, c.currency)}
                    </span>
                    {c.status === 'partially_paid' ? (
                      <Badge tone="warning">{CHECK_STATUS_LABELS[c.status]}</Badge>
                    ) : status === 'closed' ? (
                      <Badge tone={c.status === 'paid' ? 'info' : 'success'}>
                        {CHECK_STATUS_LABELS[c.status]}
                      </Badge>
                    ) : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <Pagination page={page} pageSize={30} total={list.data.total} onPage={setPage} />
        </>
      )}
    </div>
  );

  return (
    <>
      <PageHeader
        title="Kasa"
        description="Adisyonlar, tahsilat, indirim ve iade. Liste 10 saniyede bir yenilenir."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canSell ? (
              <Button
                onClick={() => setQuickSale(true)}
                icon={<Zap className="size-4" aria-hidden />}
              >
                Hızlı satış
              </Button>
            ) : null}
            {branches.length > 1 ? (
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
            ) : null}
          </div>
        }
      />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(300px,380px)_1fr]">
        <div className={checkId ? 'hidden lg:block' : ''}>{listView}</div>
        <div className={checkId ? '' : 'hidden lg:block'}>
          {!checkId ? (
            <div className="rounded-card-lg border border-dashed border-border bg-surface">
              <EmptyState
                icon={ReceiptIcon}
                title="Adisyon seçin"
                description="Tahsilat için soldan bir adisyon seçin."
              />
            </div>
          ) : (
            <>
              <Button
                variant="ghost"
                className="mb-3 lg:hidden"
                onClick={() => setCheckId(null)}
                icon={<ArrowLeft className="size-4" aria-hidden />}
              >
                Adisyonlar
              </Button>
              {detail.error ? (
                <ErrorState message={detail.error.message} onRetry={detail.reload} />
              ) : !detail.data || detail.data.id !== checkId ? (
                <LoadingRows rows={8} />
              ) : (
                <CheckPanel
                  check={detail.data}
                  onChange={(next) => {
                    detail.setData(() => next);
                    void reload();
                  }}
                />
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
}
