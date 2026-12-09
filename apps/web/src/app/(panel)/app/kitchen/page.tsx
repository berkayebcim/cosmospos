'use client';

import { LowStockPanel } from '../../../../components/stock/low-stock-panel';
import {
  BellRing,
  ChefHat,
  Printer,
  Settings2,
  Type,
  Maximize2,
  Minimize2,
  Undo2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { KitchenBoard, KitchenPendingOrder, KitchenTicketView } from '@cosmospos/types';
import { KitchenSlip } from '../../../../components/kitchen/kitchen-slip';
import { printSlip } from '../../../../components/pos/receipt';
import {
  elapsedMinutes,
  formatElapsed,
  TicketCard,
} from '../../../../components/kitchen/ticket-card';
import { StationsDrawer } from '../../../../components/kitchen/stations-drawer';
import { useBranches } from '../../../../components/shell/branch-context';
import { useSession } from '../../../../components/session/session-provider';
import { Button } from '../../../../components/ui/button';
import { FormField, Select, Textarea } from '../../../../components/ui/form';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingRows,
  PageHeader,
} from '../../../../components/ui/layout';
import { ConfirmDialog, useToast } from '../../../../components/ui/overlay';
import { api } from '../../../../lib/auth-client';
import { chime } from '../../../../lib/chime';
import { errorMessage, qs, useApi } from '../../../../lib/use-api';

const POLL_MS = 5_000;
const SOUND_KEY = 'cosmospos:kds-sound';
const AUTOPRINT_KEY = 'cosmospos:kds-autoprint';
const STATION_KEY = 'cosmospos:kds-station';
const LARGE_KEY = 'cosmospos:kds-large';

export default function KitchenPage() {
  const { can, hasModule } = useSession();
  const toast = useToast();
  const { branches, selected, select } = useBranches();
  const branchId = selected !== 'all' ? selected : (branches[0]?.id ?? null);
  const [stationId, setStationId] = useState('');
  const [sound, setSound] = useState(false);
  const [autoPrint, setAutoPrint] = useState(false);
  const [slips, setSlips] = useState<KitchenTicketView[]>([]);
  const printedRef = useRef<Set<string> | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<string | null>(null);
  const [showRecent, setShowRecent] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [large, setLarge] = useState(false);
  const [stationsOpen, setStationsOpen] = useState(false);
  const [rejecting, setRejecting] = useState<KitchenPendingOrder | null>(null);
  const [reason, setReason] = useState('');
  const seen = useRef<Set<string> | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSound(localStorage.getItem(SOUND_KEY) === '1');
    setAutoPrint(localStorage.getItem(AUTOPRINT_KEY) === '1');
    setStationId(localStorage.getItem(STATION_KEY) ?? '');
    setLarge(localStorage.getItem(LARGE_KEY) === '1');
  }, []);

  const canProcess = can('kitchen.process');
  const board = useApi<KitchenBoard>(
    can('kitchen.view') && branchId
      ? `/branches/${branchId}/kitchen${qs({ stationId: stationId || undefined })}`
      : null,
  );
  const { reload, data } = board;

  useEffect(() => {
    const id = setInterval(() => {
      setNow(Date.now());
      if (document.visibilityState === 'visible') void reload();
    }, POLL_MS);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(id);
      clearInterval(tick);
    };
  }, [reload]);

  // Chime when a ticket or a pending order appears that this screen has not shown yet.
  useEffect(() => {
    if (!data) return;
    const ids = [...data.tickets.map((t) => t.id), ...data.pending.map((p) => p.orderId)];
    const soundOn = data.stations.some((s) => s.soundEnabled && (!stationId || s.id === stationId));
    if (seen.current && sound && soundOn && ids.some((id) => !seen.current!.has(id))) chime();
    seen.current = new Set(ids);
  }, [data, sound, stationId]);

  // Auto print: slips for tickets this screen has not seen yet (first load only marks them).
  useEffect(() => {
    if (!data) return;
    // Only recent tickets: switching station or branch must not reprint the whole board.
    const recent = Date.now() - 2 * 60_000;
    const fresh = data.tickets.filter(
      (t) =>
        !printedRef.current?.has(t.id) && new Date(t.acceptedAt ?? t.placedAt).getTime() > recent,
    );
    const first = printedRef.current === null;
    printedRef.current = new Set([...(printedRef.current ?? []), ...data.tickets.map((t) => t.id)]);
    if (!first && autoPrint && fresh.length) setSlips(fresh);
  }, [data, autoPrint]);
  useEffect(() => {
    if (slips.length === 0) return;
    const id = requestAnimationFrame(() => {
      printSlip();
      setSlips([]);
    });
    return () => cancelAnimationFrame(id);
  }, [slips]);

  // A station from another branch (or a deleted one) must not filter the board empty.
  useEffect(() => {
    if (data && stationId && !data.stations.some((s) => s.id === stationId)) setStationId('');
  }, [data, stationId]);

  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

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

  if (!can('kitchen.view')) return <ForbiddenState />;

  const toggleSound = () => {
    const next = !sound;
    setSound(next);
    localStorage.setItem(SOUND_KEY, next ? '1' : '0');
    if (next) chime(); // also unlocks audio after a user gesture
  };
  const chooseStation = (id: string) => {
    setStationId(id);
    localStorage.setItem(STATION_KEY, id);
  };
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void rootRef.current?.requestFullscreen?.();
  };

  const tickets = data?.tickets ?? [];
  const pending = data?.pending ?? [];

  return (
    <div ref={rootRef} className={`${fullscreen ? 'overflow-auto bg-background p-6' : ''}`}>
      <PageHeader
        title="Mutfak"
        description="İstasyon fişleri. Ürüne dokunarak tek tek, alttaki düğmeyle toplu hazır işaretleyin."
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
              onClick={toggleSound}
              aria-pressed={sound}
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
            <Button
              variant="secondary"
              aria-pressed={autoPrint}
              title="Yeni gelen fişleri bu cihazın yazıcısına gönderir. Sessiz yazdırma için tarayıcıyı kiosk yazdırma modunda açın."
              onClick={() => {
                localStorage.setItem(AUTOPRINT_KEY, autoPrint ? '0' : '1');
                setAutoPrint(!autoPrint);
              }}
              icon={<Printer className="size-4" aria-hidden />}
            >
              {autoPrint ? 'Otomatik fiş açık' : 'Otomatik fiş kapalı'}
            </Button>
            <Button
              variant="secondary"
              onClick={toggleFullscreen}
              icon={
                fullscreen ? (
                  <Minimize2 className="size-4" aria-hidden />
                ) : (
                  <Maximize2 className="size-4" aria-hidden />
                )
              }
            >
              {fullscreen ? 'Küçült' : 'Tam ekran'}
            </Button>
            <Button
              variant="secondary"
              aria-pressed={large}
              onClick={() => {
                setLarge(!large);
                localStorage.setItem(LARGE_KEY, large ? '0' : '1');
              }}
              icon={<Type className="size-4" aria-hidden />}
            >
              {large ? 'Normal yazı' : 'Büyük yazı'}
            </Button>
            {branchId && can('branch.manage', branchId) ? (
              <Button
                variant="secondary"
                onClick={() => setStationsOpen(true)}
                icon={<Settings2 className="size-4" aria-hidden />}
              >
                İstasyonlar
              </Button>
            ) : null}
          </div>
        }
      />

      {data ? (
        <div
          role="tablist"
          aria-label="İstasyon"
          className="mb-5 flex gap-2 overflow-x-auto [scrollbar-width:none]"
        >
          {[{ id: '', name: 'Tüm istasyonlar', isActive: true }, ...data.stations].map((s) => (
            <button
              key={s.id || 'all'}
              type="button"
              role="tab"
              aria-selected={stationId === s.id}
              onClick={() => chooseStation(s.id)}
              className={`inline-flex h-11 shrink-0 cursor-pointer items-center rounded-full border px-4 text-sm font-medium transition ${
                stationId === s.id
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-surface hover:bg-surface-muted'
              } ${s.isActive ? '' : 'opacity-60'}`}
            >
              {s.name}
              {s.isActive ? null : ' (pasif)'}
            </button>
          ))}
        </div>
      ) : null}

      {branchId && can('stock.view', branchId) && hasModule('module.stock') ? (
        <LowStockPanel branchId={branchId} />
      ) : null}

      {!branchId ? (
        <EmptyState icon={ChefHat} title="Şube yok" />
      ) : board.error ? (
        <ErrorState message={board.error.message} onRetry={reload} />
      ) : !data ? (
        <LoadingRows rows={6} />
      ) : (
        <>
          {pending.length > 0 ? (
            <section
              aria-labelledby="kds-pending"
              className="mb-6 rounded-card-lg border border-warning/50 bg-warning/10 p-4"
            >
              <h2 id="kds-pending" className="mb-3 flex items-center gap-2 text-sm font-semibold">
                <BellRing className="size-4 text-warning" aria-hidden />
                Onay bekleyen QR siparişleri ({pending.length})
              </h2>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {pending.map((p) => (
                  <div key={p.orderId} className="rounded-card border border-border bg-surface p-4">
                    <div className="mb-2 flex items-baseline justify-between gap-2">
                      <span className="text-lg font-bold tabular-nums">
                        #{p.orderNumber}{' '}
                        <span className="text-sm font-semibold">
                          {p.table ? `Masa ${p.table.number}` : 'Masasız'}
                        </span>
                      </span>
                      <span className="text-sm tabular-nums text-muted">
                        {formatElapsed(p.placedAt, now)}
                      </span>
                    </div>
                    <ul className="mb-3 space-y-1 text-sm">
                      {p.items.map((i, idx) => (
                        <li key={idx}>
                          <span className="font-semibold tabular-nums">{i.quantity}×</span> {i.name}
                          {i.added.length ? (
                            <span className="text-success"> + {i.added.join(', ')}</span>
                          ) : null}
                          {i.removed.length ? (
                            <span className="text-danger"> − {i.removed.join(', ')}</span>
                          ) : null}
                          {i.note ? (
                            <span className="block text-xs text-muted">Not: {i.note}</span>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                    {p.customerNote ? (
                      <p className="mb-3 rounded-md bg-info/10 px-2 py-1 text-sm">
                        {p.customerNote}
                      </p>
                    ) : null}
                    <div className="flex gap-2">
                      <Button
                        variant="danger"
                        className="flex-1"
                        disabled={busy !== null}
                        onClick={() => {
                          setReason('');
                          setRejecting(p);
                        }}
                        icon={<X className="size-4" aria-hidden />}
                      >
                        Reddet
                      </Button>
                      <Button
                        className="flex-1"
                        loading={busy === p.orderId}
                        disabled={busy !== null}
                        onClick={() =>
                          run(
                            p.orderId,
                            () =>
                              api(`/orders/${p.orderId}/actions`, {
                                method: 'POST',
                                body: { action: 'accept' },
                              }),
                            `Sipariş #${p.orderNumber} onaylandı.`,
                          )
                        }
                      >
                        Onayla
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {tickets.length === 0 ? (
            <div className="rounded-card-lg border border-border bg-surface">
              <EmptyState
                icon={ChefHat}
                title="Bekleyen fiş yok"
                description="Onaylanan siparişler istasyonlara göre burada görünür. Ekran 5 saniyede bir yenilenir."
              />
            </div>
          ) : (
            <div
              className="grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4"
              style={large ? { zoom: 1.2 } : undefined}
            >
              {tickets.map((t) => (
                <TicketCard
                  key={t.id}
                  ticket={t}
                  onPrint={() => setSlips([t])}
                  now={now}
                  busy={busy === t.id}
                  canProcess={canProcess}
                  onStart={() =>
                    run(t.id, () => api(`/kitchen/tickets/${t.id}/start`, { method: 'POST' }))
                  }
                  onReady={(itemIds) =>
                    run(
                      t.id,
                      () =>
                        api(`/kitchen/tickets/${t.id}/ready`, {
                          method: 'POST',
                          body: { itemIds },
                        }),
                      itemIds ? undefined : `#${t.orderNumber} ${t.station.name} hazır.`,
                    )
                  }
                />
              ))}
            </div>
          )}

          <section className="mt-8">
            <button
              type="button"
              onClick={() => setShowRecent((v) => !v)}
              aria-expanded={showRecent}
              className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-muted hover:text-foreground"
            >
              <Undo2 className="size-4" aria-hidden />
              Son 30 dakikada hazırlananlar ({data.recent.length})
            </button>
            {showRecent ? (
              data.recent.length === 0 ? (
                <p className="mt-3 text-sm text-muted">Henüz hazırlanan fiş yok.</p>
              ) : (
                <ul className="mt-3 divide-y divide-border rounded-card border border-border bg-surface">
                  {data.recent.map((t) => (
                    <li
                      key={t.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm"
                    >
                      <span>
                        <span className="font-semibold tabular-nums">#{t.orderNumber}</span> ·{' '}
                        {t.table ? `Masa ${t.table.number}` : 'Masasız'} · {t.station.name}
                      </span>
                      <span className="text-muted">
                        {t.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                        {t.readyAt ? ` · ${elapsedMinutes(t.readyAt, now)} dk önce` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              )
            ) : null}
          </section>
        </>
      )}

      {branchId && data ? (
        <StationsDrawer
          open={stationsOpen}
          onClose={() => setStationsOpen(false)}
          branchId={branchId}
          stations={data.stations}
          onSaved={() => void reload()}
        />
      ) : null}

      <ConfirmDialog
        open={rejecting !== null}
        onClose={() => setRejecting(null)}
        title={rejecting ? `Sipariş #${rejecting.orderNumber} reddedilsin mi?` : ''}
        description="Müşteri, siparişinin reddedildiğini QR ekranında görür."
        confirmLabel="Reddet"
        loading={busy === rejecting?.orderId}
        onConfirm={() => {
          if (!rejecting) return;
          if (reason.trim().length < 3) {
            toast.error('Ret gerekçesi en az 3 karakter olmalı.');
            return;
          }
          const target = rejecting;
          void run(
            target.orderId,
            () =>
              api(`/orders/${target.orderId}/actions`, {
                method: 'POST',
                body: { action: 'reject', reason: reason.trim() },
              }),
            `Sipariş #${target.orderNumber} reddedildi.`,
          ).then(() => setRejecting(null));
        }}
      >
        <FormField label="Gerekçe" required>
          <Textarea
            id="kds-reject-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={280}
            rows={3}
            placeholder="ör. Ürün tükendi"
          />
        </FormField>
      </ConfirmDialog>
      <KitchenSlip tickets={slips} />
    </div>
  );
}
