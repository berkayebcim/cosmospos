'use client';

import {
  Banknote,
  BellRing,
  Check,
  ConciergeBell,
  CreditCard,
  HandPlatter,
  LayoutGrid,
  Plus,
  Receipt,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ServiceBoard,
  ServiceDeliveryView,
  ServiceTable,
  WaiterCallView,
} from '@cosmospos/types';
import { TakeOrder } from '../../../../components/service/take-order';
import { useBranches } from '../../../../components/shell/branch-context';
import { useSession } from '../../../../components/session/session-provider';
import { Badge } from '../../../../components/ui/badge';
import { Button } from '../../../../components/ui/button';
import { Select } from '../../../../components/ui/form';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingRows,
  PageHeader,
} from '../../../../components/ui/layout';
import { Drawer, useToast } from '../../../../components/ui/overlay';
import { api } from '../../../../lib/auth-client';
import { chime } from '../../../../lib/chime';
import { TABLE_STATUS_LABELS, TABLE_STATUS_TONES } from '../../../../lib/menu-labels';
import { formatMoney } from '../../../../lib/money';
import { errorMessage, useApi } from '../../../../lib/use-api';

type Tab = 'tables' | 'ready' | 'calls';
const POLL_MS = 5_000;
const SOUND_KEY = 'cosmospos:waiter-sound';

const CALL_LABELS: Record<WaiterCallView['reason'], string> = {
  waiter: 'Garson çağırıyor',
  bill: 'Hesap istiyor',
  pay_card: 'Masada kartla ödeyecek · POS cihazını götürün',
  pay_cash: 'Nakit ödeyecek',
  other: 'Yardım istiyor',
};

function minutesAgo(iso: string, now: number): string {
  const min = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
  return min < 1 ? 'şimdi' : min < 60 ? `${min} dk` : `${Math.floor(min / 60)} sa ${min % 60} dk`;
}

const tableLabel = (t: { number: number; name: string | null }) =>
  `Masa ${t.number}${t.name && t.name !== `Masa ${t.number}` ? ` · ${t.name}` : ''}`;

export default function WaitersPage() {
  const { can } = useSession();
  const toast = useToast();
  const { branches, selected, select } = useBranches();
  const branchId = selected !== 'all' ? selected : (branches[0]?.id ?? null);
  const [tab, setTab] = useState<Tab>('tables');
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<string | null>(null);
  const [sound, setSound] = useState(false);
  const [openTable, setOpenTable] = useState<string | null>(null);
  const [ordering, setOrdering] = useState<ServiceTable | null>(null);
  const [moveTo, setMoveTo] = useState('');
  const seen = useRef<Set<string> | null>(null);

  const board = useApi<ServiceBoard>(
    can('service.view') && branchId ? `/branches/${branchId}/service` : null,
  );
  const { data, reload } = board;
  const canProcess = branchId ? can('service.process', branchId) : false;
  const canOrder = branchId ? can('order.create', branchId) : false;
  const canMove = branchId ? can('order.update', branchId) : false;

  useEffect(() => setSound(localStorage.getItem(SOUND_KEY) === '1'), []);
  useEffect(() => {
    const id = setInterval(() => {
      setNow(Date.now());
      if (document.visibilityState === 'visible') void reload();
    }, POLL_MS);
    return () => clearInterval(id);
  }, [reload]);

  // Chime for new calls and newly ready items.
  useEffect(() => {
    if (!data) return;
    const ids = [...data.calls.map((c) => c.id), ...data.deliveries.map((d) => d.id)];
    if (seen.current && sound && ids.some((id) => !seen.current!.has(id))) chime();
    seen.current = new Set(ids);
  }, [data, sound]);

  const run = useCallback(
    async (key: string, fn: () => Promise<unknown>, success?: string) => {
      setBusy(key);
      try {
        await fn();
        if (success) toast.success(success);
      } catch (err) {
        toast.error(errorMessage(err));
      } finally {
        setBusy(null);
        void reload();
      }
    },
    [reload, toast],
  );
  const deliver = (action: 'pickup' | 'serve', ids: string[], key: string, success: string) =>
    run(
      key,
      () => api('/service/deliveries/actions', { method: 'POST', body: { action, ids } }),
      success,
    );
  const callAction = (id: string, action: 'acknowledge' | 'resolve') =>
    run(
      id,
      () => api(`/service/calls/${id}/actions`, { method: 'POST', body: { action } }),
      action === 'resolve' ? 'Çağrı kapatıldı.' : undefined,
    );

  const byTable = useMemo(() => {
    const groups = new Map<string, { label: string; items: ServiceDeliveryView[] }>();
    for (const d of data?.deliveries ?? []) {
      const key = d.table?.id ?? `order-${d.orderId}`;
      const label = d.table ? tableLabel(d.table) : `Masasız · #${d.orderNumber}`;
      const g = groups.get(key) ?? { label, items: [] };
      g.items.push(d);
      groups.set(key, g);
    }
    return [...groups.entries()];
  }, [data]);

  if (!can('service.view')) return <ForbiddenState />;

  if (ordering && branchId) {
    return (
      <TakeOrder
        branchId={branchId}
        table={ordering}
        onCancel={() => setOrdering(null)}
        onDone={() => {
          setOrdering(null);
          void reload();
        }}
      />
    );
  }

  const tableOpen = data?.tables.find((t) => t.id === openTable) ?? null;
  const tableDeliveries = data?.deliveries.filter((d) => d.table?.id === openTable) ?? [];
  const tableCalls = data?.calls.filter((c) => c.table.id === openTable) ?? [];
  const currency = data?.currency ?? 'TRY';

  const TABS: { key: Tab; label: string; count: number; icon: typeof LayoutGrid }[] = [
    { key: 'tables', label: 'Masalar', count: 0, icon: LayoutGrid },
    {
      key: 'ready',
      label: 'Hazır ürünler',
      count: data?.deliveries.length ?? 0,
      icon: HandPlatter,
    },
    { key: 'calls', label: 'Çağrılar', count: data?.calls.length ?? 0, icon: BellRing },
  ];

  return (
    <>
      <PageHeader
        title="Garson"
        description="Masalar, mutfaktan çıkan ürünler ve müşteri çağrıları. 5 saniyede bir yenilenir."
        actions={
          <div className="flex flex-wrap items-center gap-2">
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
            <Button
              variant="secondary"
              aria-pressed={sound}
              onClick={() => {
                const next = !sound;
                setSound(next);
                localStorage.setItem(SOUND_KEY, next ? '1' : '0');
                if (next) chime();
              }}
              icon={
                sound ? (
                  <Volume2 className="size-4" aria-hidden />
                ) : (
                  <VolumeX className="size-4" aria-hidden />
                )
              }
            >
              {sound ? 'Ses açık' : 'Ses kapalı'}
            </Button>
          </div>
        }
      />

      <div
        role="tablist"
        aria-label="Garson ekranı"
        className="mb-5 grid grid-cols-3 gap-2 sm:flex"
      >
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            type="button"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`inline-flex h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border px-3 text-sm font-medium transition sm:px-4 ${
              tab === t.key
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-surface hover:bg-surface-muted'
            }`}
          >
            <t.icon className="size-4 shrink-0" aria-hidden />
            <span className="truncate">{t.label}</span>
            {t.count > 0 ? (
              <span
                className={`rounded-full px-1.5 text-xs font-semibold tabular-nums ${
                  tab === t.key
                    ? 'bg-white/25'
                    : t.key === 'calls'
                      ? 'bg-danger text-white'
                      : 'bg-primary/15 text-primary'
                }`}
              >
                {t.count}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      {!branchId ? (
        <EmptyState icon={LayoutGrid} title="Şube yok" />
      ) : board.error ? (
        <ErrorState message={board.error.message} onRetry={reload} />
      ) : !data ? (
        <LoadingRows rows={6} />
      ) : tab === 'tables' ? (
        data.tables.length === 0 ? (
          <div className="rounded-card-lg border border-border bg-surface">
            <EmptyState
              icon={LayoutGrid}
              title="Masa yok"
              description="Masalar ekranından masa ekleyin."
            />
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
            {data.tables.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setOpenTable(t.id)}
                className={`relative flex min-h-28 cursor-pointer flex-col justify-between rounded-card-lg border-2 p-3 text-left transition hover:-translate-y-0.5 hover:shadow-card ${TABLE_STATUS_TONES[t.status]}`}
                aria-label={`${tableLabel(t)}, ${TABLE_STATUS_LABELS[t.status]}${t.openCalls ? `, ${t.openCalls} çağrı` : ''}${t.readyCount ? `, ${t.readyCount} hazır ürün` : ''}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-2xl font-bold text-foreground tabular-nums">
                    {t.number}
                  </span>
                  <span className="flex gap-1">
                    {t.openCalls ? (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-danger px-1.5 py-0.5 text-xs font-semibold text-white motion-safe:animate-pulse">
                        <BellRing className="size-3" aria-hidden />
                        {t.openCalls}
                      </span>
                    ) : null}
                    {t.readyCount ? (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-primary px-1.5 py-0.5 text-xs font-semibold text-primary-foreground">
                        <HandPlatter className="size-3" aria-hidden />
                        {t.readyCount}
                      </span>
                    ) : null}
                  </span>
                </div>
                <div>
                  <div className="text-xs font-semibold">{TABLE_STATUS_LABELS[t.status]}</div>
                  <div className="text-xs text-muted tabular-nums">
                    {t.openedAt
                      ? `${minutesAgo(t.openedAt, now)} · ${formatMoney(t.totalMinor, currency)}`
                      : `${t.capacity} kişilik${t.area ? ` · ${t.area.name}` : ''}`}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )
      ) : tab === 'ready' ? (
        byTable.length === 0 ? (
          <div className="rounded-card-lg border border-border bg-surface">
            <EmptyState
              icon={HandPlatter}
              title="Servis bekleyen ürün yok"
              description="Mutfak bir ürünü hazır işaretlediğinde burada görünür."
            />
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {byTable.map(([key, g]) => (
              <DeliveryGroup
                key={key}
                label={g.label}
                items={g.items}
                now={now}
                busy={busy}
                canProcess={canProcess}
                onPickup={(ids, k) => deliver('pickup', ids, k, 'Teslim alındı.')}
                onServe={(ids, k) => deliver('serve', ids, k, 'Servis edildi.')}
                groupKey={key}
              />
            ))}
          </div>
        )
      ) : data.calls.length === 0 ? (
        <div className="rounded-card-lg border border-border bg-surface">
          <EmptyState
            icon={BellRing}
            title="Açık çağrı yok"
            description="Müşteri QR menüden garson çağırdığında veya hesap istediğinde burada görünür."
          />
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {data.calls.map((c) => (
            <CallCard
              key={c.id}
              call={c}
              now={now}
              busy={busy === c.id}
              canProcess={canProcess}
              onAction={callAction}
            />
          ))}
        </ul>
      )}

      <Drawer
        open={tableOpen !== null}
        onClose={() => {
          setOpenTable(null);
          setMoveTo('');
        }}
        title={tableOpen ? tableLabel(tableOpen) : ''}
        description={
          tableOpen
            ? `${TABLE_STATUS_LABELS[tableOpen.status]}${tableOpen.openedAt ? ` · ${minutesAgo(tableOpen.openedAt, now)} önce açıldı` : ''}`
            : undefined
        }
        footer={
          tableOpen && canOrder ? (
            <Button
              block
              size="lg"
              onClick={() => {
                setOrdering(tableOpen);
                setOpenTable(null);
              }}
              icon={<Plus className="size-4" aria-hidden />}
            >
              Sipariş al
            </Button>
          ) : undefined
        }
      >
        {tableOpen ? (
          <div className="space-y-6">
            <dl className="grid grid-cols-3 gap-3 text-center">
              <div className="rounded-card border border-border p-3">
                <dt className="text-xs text-muted">Sipariş</dt>
                <dd className="text-lg font-semibold tabular-nums">{tableOpen.orderCount}</dd>
              </div>
              <div className="rounded-card border border-border p-3">
                <dt className="text-xs text-muted">Hesap</dt>
                <dd className="text-lg font-semibold tabular-nums">
                  {formatMoney(tableOpen.totalMinor, currency)}
                </dd>
              </div>
              <div className="rounded-card border border-border p-3">
                <dt className="text-xs text-muted">Kişi</dt>
                <dd className="text-lg font-semibold tabular-nums">{tableOpen.capacity}</dd>
              </div>
            </dl>

            {tableCalls.length > 0 ? (
              <section>
                <h3 className="mb-2 text-sm font-semibold">Çağrılar</h3>
                <ul className="space-y-2">
                  {tableCalls.map((c) => (
                    <CallCard
                      key={c.id}
                      call={c}
                      now={now}
                      busy={busy === c.id}
                      canProcess={canProcess}
                      onAction={callAction}
                      compact
                    />
                  ))}
                </ul>
              </section>
            ) : null}

            {tableDeliveries.length > 0 ? (
              <DeliveryGroup
                label="Servis bekleyenler"
                items={tableDeliveries}
                now={now}
                busy={busy}
                canProcess={canProcess}
                onPickup={(ids, k) => deliver('pickup', ids, k, 'Teslim alındı.')}
                onServe={(ids, k) => deliver('serve', ids, k, 'Servis edildi.')}
                groupKey={`drawer-${tableOpen.id}`}
              />
            ) : null}

            {tableOpen.openedAt && canMove && branchId ? (
              <section aria-labelledby="move-h" className="rounded-card border border-border p-3">
                <h3 id="move-h" className="text-sm font-semibold">
                  Masayı taşı / birleştir
                </h3>
                <p className="mt-1 text-xs text-muted">
                  Boş masaya taşınır. Dolu masayla birleştirilirse ödenmemiş hesap o masanın
                  hesabına eklenir; ödeme veya indirim almış hesap ayrı kalır.
                </p>
                <div className="mt-3 flex gap-2">
                  <Select
                    aria-label="Hedef masa"
                    value={moveTo}
                    onChange={(e) => setMoveTo(e.target.value)}
                  >
                    <option value="">Hedef masa seçin</option>
                    {(data?.tables ?? [])
                      .filter((t) => t.id !== tableOpen.id)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {tableLabel(t)} {t.openedAt ? '· dolu (birleştir)' : '· boş (taşı)'}
                        </option>
                      ))}
                  </Select>
                  <Button
                    variant="secondary"
                    disabled={!moveTo}
                    loading={busy === 'move'}
                    onClick={() => {
                      const target = data?.tables.find((t) => t.id === moveTo);
                      void run(
                        'move',
                        async () => {
                          await api(`/branches/${branchId}/tables/${tableOpen.id}/transfer`, {
                            method: 'POST',
                            body: { targetTableId: moveTo },
                          });
                          setOpenTable(moveTo);
                          setMoveTo('');
                        },
                        target?.openedAt ? 'Masalar birleştirildi.' : 'Masa taşındı.',
                      );
                    }}
                  >
                    Uygula
                  </Button>
                </div>
              </section>
            ) : null}

            {tableCalls.length === 0 && tableDeliveries.length === 0 ? (
              <p className="text-sm text-muted">
                {tableOpen.openedAt
                  ? 'Bu masada bekleyen servis veya çağrı yok.'
                  : 'Masa boş. Sipariş alarak masayı açabilirsiniz.'}
              </p>
            ) : null}
          </div>
        ) : null}
      </Drawer>
    </>
  );
}

function DeliveryGroup({
  label,
  items,
  now,
  busy,
  canProcess,
  onPickup,
  onServe,
  groupKey,
}: {
  label: string;
  items: ServiceDeliveryView[];
  now: number;
  busy: string | null;
  canProcess: boolean;
  onPickup: (ids: string[], key: string) => void;
  onServe: (ids: string[], key: string) => void;
  groupKey: string;
}) {
  return (
    <section className="rounded-card-lg border border-border bg-surface" aria-label={label}>
      <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
        <h3 className="font-semibold">{label}</h3>
        {canProcess ? (
          <Button
            size="sm"
            loading={busy === groupKey}
            disabled={busy !== null}
            onClick={() =>
              onServe(
                items.map((i) => i.id),
                groupKey,
              )
            }
            icon={<Check className="size-4" aria-hidden />}
          >
            Tümünü servis et
          </Button>
        ) : null}
      </header>
      <ul className="divide-y divide-border">
        {items.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="font-medium">
                <span className="tabular-nums">{d.quantity}×</span> {d.name}
              </div>
              {d.added.length ? (
                <div className="text-xs text-success">+ {d.added.join(', ')}</div>
              ) : null}
              {d.removed.length ? (
                <div className="text-xs font-semibold text-danger">− {d.removed.join(', ')}</div>
              ) : null}
              {d.note ? <div className="text-xs">Not: {d.note}</div> : null}
              <div className="mt-0.5 text-xs text-muted">
                #{d.orderNumber} · {d.station} · {minutesAgo(d.readyAt, now)} önce hazır
                {d.status === 'picked_up' && d.pickedUpBy ? ` · ${d.pickedUpBy} aldı` : ''}
              </div>
            </div>
            {d.status === 'picked_up' ? (
              <Badge tone="info">Teslim alındı</Badge>
            ) : (
              <Badge tone="primary">Hazır</Badge>
            )}
            {canProcess ? (
              <div className="flex gap-2">
                {d.status === 'ready' ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={busy === `p-${d.id}`}
                    disabled={busy !== null}
                    onClick={() => onPickup([d.id], `p-${d.id}`)}
                  >
                    Teslim al
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  loading={busy === `s-${d.id}`}
                  disabled={busy !== null}
                  onClick={() => onServe([d.id], `s-${d.id}`)}
                >
                  Servis et
                </Button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function CallCard({
  call,
  now,
  busy,
  canProcess,
  onAction,
  compact = false,
}: {
  call: WaiterCallView;
  now: number;
  busy: boolean;
  canProcess: boolean;
  onAction: (id: string, action: 'acknowledge' | 'resolve') => void;
  compact?: boolean;
}) {
  const Icon =
    call.reason === 'pay_card'
      ? CreditCard
      : call.reason === 'pay_cash'
        ? Banknote
        : call.reason === 'bill'
          ? Receipt
          : ConciergeBell;
  return (
    <li
      className={`rounded-card-lg border p-4 ${
        call.status === 'open' ? 'border-danger/50 bg-danger/5' : 'border-border bg-surface'
      }`}
    >
      <div className="flex items-start gap-3">
        <span
          className={`inline-flex size-10 shrink-0 items-center justify-center rounded-full ${
            call.status === 'open' ? 'bg-danger text-white' : 'bg-surface-muted text-muted'
          }`}
          aria-hidden
        >
          <Icon className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          {!compact ? <div className="font-semibold">{tableLabel(call.table)}</div> : null}
          <div className={compact ? 'font-medium' : 'text-sm'}>{CALL_LABELS[call.reason]}</div>
          {call.note ? <div className="text-sm text-muted">“{call.note}”</div> : null}
          <div className="mt-0.5 text-xs text-muted">
            {minutesAgo(call.createdAt, now)} önce
            {call.status === 'acknowledged' && call.acknowledgedBy
              ? ` · ${call.acknowledgedBy} ilgileniyor`
              : ''}
          </div>
        </div>
      </div>
      {canProcess ? (
        <div className="mt-3 flex gap-2">
          {call.status === 'open' ? (
            <Button
              variant="secondary"
              className="flex-1"
              disabled={busy}
              onClick={() => onAction(call.id, 'acknowledge')}
            >
              İlgileniyorum
            </Button>
          ) : null}
          <Button className="flex-1" loading={busy} onClick={() => onAction(call.id, 'resolve')}>
            Tamamlandı
          </Button>
        </div>
      ) : null}
    </li>
  );
}
