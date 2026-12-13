'use client';

import { PlugZap, Bike, Check, Link2, Plus, Trash2, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type {
  DeliveryBoard,
  DeliveryBoardOrder,
  DeliveryChannelView,
  DeliveryRejectOption,
} from '@cosmospos/types';
import { useBranches } from '../../../../components/shell/branch-context';
import { useSession } from '../../../../components/session/session-provider';
import { Badge } from '../../../../components/ui/badge';
import { Button, buttonClass } from '../../../../components/ui/button';
import { FormField, Input, Select, Textarea } from '../../../../components/ui/form';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingRows,
  PageHeader,
} from '../../../../components/ui/layout';
import { ConfirmDialog, Modal, useToast } from '../../../../components/ui/overlay';
import { api } from '../../../../lib/auth-client';
import {
  CHANNEL_STATUS,
  PAYMENT_TYPE_LABELS,
  PROVIDER_LABELS,
  SYNC_LABELS,
} from '../../../../lib/delivery';
import { formatMoney, inputToMinor } from '../../../../lib/money';
import { errorMessage, fieldErrors, qs, useApi } from '../../../../lib/use-api';

import { useMenuProducts, VariantSelect } from '../../../../components/delivery/menu-pick';

const POLL_MS = 15_000;
const NEW: string[] = ['placed', 'pending_acceptance'];
const COOKING: string[] = ['accepted', 'preparing', 'partially_ready'];

const time = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '—';

export default function DeliveryPage() {
  const { can } = useSession();
  const { selected } = useBranches();
  const branchId = selected === 'all' ? undefined : selected;
  const board = useApi<DeliveryBoard>(
    can('order.view') ? `/delivery/board${qs({ branchId })}` : null,
  );
  const { reload } = board;
  const manage = can('delivery.manage');
  const [entering, setEntering] = useState<DeliveryChannelView | null>(null);

  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') void reload();
    }, POLL_MS);
    return () => clearInterval(id);
  }, [reload]);

  if (!can('order.view')) return <ForbiddenState />;

  const orders = board.data?.orders ?? [];
  const columns = [
    { key: 'new', title: 'Yeni', rows: orders.filter((o) => NEW.includes(o.status)) },
    { key: 'cook', title: 'Hazırlanıyor', rows: orders.filter((o) => COOKING.includes(o.status)) },
    {
      key: 'ready',
      title: 'Kurye bekliyor',
      rows: orders.filter((o) => o.status === 'ready' || o.status === 'picked_up'),
    },
  ];

  return (
    <>
      <PageHeader
        title="Online Siparişler"
        description="Yemeksepeti, Getir Yemek, Trendyol Yemek ve Migros Yemek siparişlerini tek ekrandan kabul edin, mutfağa gönderin ve kuryeye teslim edin."
        actions={
          manage ? (
            <Link href="/app/integrations" className={buttonClass('secondary')}>
              <PlugZap className="size-4" aria-hidden />
              Bağlantıları yönet
            </Link>
          ) : null
        }
      />

      {board.error ? (
        <ErrorState message={board.error.message} onRetry={reload} />
      ) : !board.data ? (
        <div className="rounded-card-lg border border-border bg-surface px-6 py-4">
          <LoadingRows rows={6} />
        </div>
      ) : (
        <>
          <section aria-labelledby="channels-h" className="mb-6">
            <h2 id="channels-h" className="sr-only">
              Bağlantılar
            </h2>
            {board.data.channels.length === 0 ? (
              <div className="rounded-card-lg border border-border bg-surface">
                <EmptyState
                  icon={Link2}
                  title="Bağlı platform yok"
                  description={
                    manage
                      ? 'Yemek platformlarını Entegrasyonlar sayfasından bağlayın; gelen siparişler burada görünür.'
                      : 'Platform bağlantısı için işletme yöneticinize başvurun.'
                  }
                  action={
                    manage ? (
                      <Link href="/app/integrations" className={buttonClass('primary')}>
                        Entegrasyonlara git
                      </Link>
                    ) : null
                  }
                />
              </div>
            ) : (
              <ul className="flex flex-wrap gap-2">
                {board.data.channels.map((c) => (
                  <ChannelChip
                    key={c.id}
                    channel={c}
                    canEnter={can('order.create')}
                    onEnter={() => setEntering(c)}
                  />
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="orders-h">
            <h2 id="orders-h" className="mb-3 text-sm font-semibold text-muted">
              Aktif siparişler
            </h2>
            <div className="grid gap-4 lg:grid-cols-3">
              {columns.map((col) => (
                <div
                  key={col.key}
                  className="rounded-card-lg border border-border bg-surface-muted/40 p-3"
                >
                  <div className="mb-3 flex items-center justify-between px-1">
                    <h3 className="font-semibold">{col.title}</h3>
                    <Badge tone={col.key === 'new' && col.rows.length ? 'warning' : 'neutral'}>
                      {col.rows.length}
                    </Badge>
                  </div>
                  <div className="grid gap-3">
                    {col.rows.length === 0 ? (
                      <p className="px-1 py-6 text-center text-sm text-muted">Sipariş yok</p>
                    ) : (
                      col.rows.map((o) => <OrderCard key={o.id} order={o} onChange={reload} />)
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {board.data.recent.length ? (
            <section aria-labelledby="recent-h" className="mt-6">
              <h2 id="recent-h" className="mb-3 text-sm font-semibold text-muted">
                Son 24 saat
              </h2>
              <ul className="divide-y divide-border rounded-card-lg border border-border bg-surface">
                {board.data.recent.map((o) => (
                  <li
                    key={o.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                  >
                    <span>
                      <span className="font-medium">
                        {PROVIDER_LABELS[o.provider]} #
                        {o.delivery?.displayCode ?? o.externalOrderId}
                      </span>
                      <span className="text-muted"> · Sipariş {o.orderNumber}</span>
                    </span>
                    <span className="flex items-center gap-3">
                      <span className="tabular-nums">{formatMoney(o.totalMinor)}</span>
                      {o.canMarkDelivered ? <DeliveredButton order={o} onDone={reload} /> : null}
                      <Badge tone={o.status === 'completed' ? 'success' : 'neutral'}>
                        {o.status === 'completed'
                          ? 'Kuryeye verildi'
                          : o.status === 'rejected'
                            ? 'Reddedildi'
                            : 'İptal'}
                      </Badge>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}

      {entering ? (
        <ManualOrderModal
          channel={entering}
          onClose={() => setEntering(null)}
          onCreated={() => {
            setEntering(null);
            void reload();
          }}
        />
      ) : null}
    </>
  );
}

/** Read-only connection status; connections are managed under Integrations. */
function ChannelChip({
  channel: c,
  canEnter,
  onEnter,
}: {
  channel: DeliveryChannelView;
  canEnter: boolean;
  onEnter: () => void;
}) {
  const st = CHANNEL_STATUS[c.status] ?? CHANNEL_STATUS.pending!;
  return (
    <li className="flex items-center gap-3 rounded-full border border-border bg-surface py-1.5 pl-4 pr-1.5 text-sm">
      <span className="font-medium">{PROVIDER_LABELS[c.provider]}</span>
      <span className="text-muted">{c.branch.name}</span>
      <Badge tone={st.tone} dot>
        {st.label}
      </Badge>
      {c.lastError ? (
        <span className="max-w-56 truncate text-xs text-danger" title={c.lastError}>
          {c.lastError}
        </span>
      ) : null}
      {canEnter && c.status !== 'disabled' && !c.officialAdapter ? (
        <Button
          size="sm"
          variant="secondary"
          icon={<Plus className="size-4" aria-hidden />}
          onClick={onEnter}
        >
          Sipariş gir
        </Button>
      ) : null}
    </li>
  );
}

/** Own courier: the platform learns about the delivery from us. */
function DeliveredButton({ order, onDone }: { order: DeliveryBoardOrder; onDone: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const done = async () => {
    setBusy(true);
    try {
      await api(`/delivery/orders/${order.id}/delivered`, { method: 'POST' });
      onDone();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button size="sm" variant="secondary" loading={busy} onClick={done}>
      Müşteriye teslim edildi
    </Button>
  );
}

function OrderCard({ order: o, onChange }: { order: DeliveryBoardOrder; onChange: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonId, setReasonId] = useState('');
  const options = useApi<DeliveryRejectOption[]>(
    rejecting && o.connected ? `/delivery/orders/${o.id}/reject-options` : null,
  );
  const act = async (path: string, body?: object) => {
    setBusy(true);
    try {
      await api(`/delivery/orders/${o.id}/${path}`, { method: 'POST', body });
      setRejecting(false);
      onChange();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const diff = o.externalTotalMinor !== null && o.externalTotalMinor !== o.totalMinor;
  return (
    <article className="rounded-xl border border-border bg-surface p-3 shadow-sm">
      <header className="flex items-start justify-between gap-2">
        <div>
          <div className="font-semibold">
            {PROVIDER_LABELS[o.provider]}{' '}
            <span className="break-all text-muted">
              #{o.delivery?.displayCode ?? o.externalOrderId}
            </span>
          </div>
          <div className="text-xs text-muted">
            Sipariş {o.orderNumber} · {time(o.createdAt)}
          </div>
        </div>
        <div className="text-right">
          <div className="font-semibold tabular-nums">{formatMoney(o.totalMinor)}</div>
          {diff ? (
            <div
              className="text-xs text-muted"
              title="Platformun müşteriden aldığı tutar (indirim/kampanya farkı olabilir)"
            >
              Platform: {formatMoney(o.externalTotalMinor!)}
            </div>
          ) : null}
        </div>
      </header>
      <ul className="mt-2 space-y-0.5 text-sm">
        {o.items.map((i, idx) => (
          <li key={idx}>
            <span className="font-medium tabular-nums">{i.quantity}×</span> {i.name}
            {i.variant ? <span className="text-muted"> ({i.variant})</span> : null}
          </li>
        ))}
      </ul>
      {o.customerNote ? (
        <p className="mt-2 rounded bg-warning/10 px-2 py-1 text-xs">Not: {o.customerNote}</p>
      ) : null}
      {o.delivery ? (
        <p className="mt-2 text-xs text-muted">
          {[o.delivery.customerName, o.delivery.address].filter(Boolean).join(' · ')}
          {o.delivery.courier
            ? ` · ${o.delivery.courier === 'platform' ? 'Platform kuryesi' : 'Kendi kuryeniz'}`
            : ''}
          {o.delivery.paymentType ? ` · ${PAYMENT_TYPE_LABELS[o.delivery.paymentType]}` : ''}
        </p>
      ) : null}
      {o.pendingSync.length ? (
        <p className="mt-2 text-xs text-muted">
          {o.connected ? 'Platforma iletiliyor' : 'Platformun ekranından da güncelleyin'}:{' '}
          {o.pendingSync
            .map(
              (x) =>
                `${SYNC_LABELS[x.action] ?? x.action}${x.status === 'failed' ? ' (iletilemedi)' : ''}`,
            )
            .join(', ')}
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        {NEW.includes(o.status) ? (
          <>
            <Button
              size="sm"
              loading={busy}
              icon={<Check className="size-4" aria-hidden />}
              onClick={() => act('accept')}
            >
              Kabul et
            </Button>
            <Button
              size="sm"
              variant="secondary"
              icon={<X className="size-4" aria-hidden />}
              onClick={() => setRejecting(true)}
            >
              Reddet
            </Button>
          </>
        ) : o.status === 'ready' ? (
          <Button
            size="sm"
            loading={busy}
            icon={<Bike className="size-4" aria-hidden />}
            onClick={() => act('handoff')}
          >
            Kuryeye teslim edildi
          </Button>
        ) : (
          <>
            <Badge tone="info">Mutfakta</Badge>
            <Button size="sm" variant="ghost" onClick={() => setRejecting(true)}>
              İptal et
            </Button>
          </>
        )}
      </div>
      <ConfirmDialog
        open={rejecting}
        onClose={() => setRejecting(false)}
        title={NEW.includes(o.status) ? 'Sipariş reddedilsin mi?' : 'Sipariş iptal edilsin mi?'}
        description="Mutfak fişleri durdurulur; stoktan düşülen malzemeler geri alınır. Kayıt silinmez."
        confirmLabel={NEW.includes(o.status) ? 'Reddet' : 'İptal et'}
        loading={busy}
        onConfirm={() => act('reject', { reason: reason.trim(), reasonId: reasonId || null })}
      >
        {options.error ? (
          <p className="mb-3 text-sm text-danger">{options.error.message}</p>
        ) : options.data?.length ? (
          <FormField label="Platforma bildirilecek neden" required>
            <Select value={reasonId} onChange={(e) => setReasonId(e.target.value)}>
              <option value="">Seçin</option>
              {options.data.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.label}
                </option>
              ))}
            </Select>
          </FormField>
        ) : null}
        <FormField label="Gerekçe" required>
          <Textarea
            rows={2}
            maxLength={280}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="ör. Ürün tükendi"
          />
        </FormField>
      </ConfirmDialog>
    </article>
  );
}

type Line = { productId: string; variantId: string; quantity: string };

function ManualOrderModal({
  channel,
  onClose,
  onCreated,
}: {
  channel: DeliveryChannelView;
  onClose: () => void;
  onCreated: () => void;
}) {
  const toast = useToast();
  const { products } = useMenuProducts(channel.branch.id);
  const [externalOrderId, setExternalOrderId] = useState('');
  const [lines, setLines] = useState<Line[]>([{ productId: '', variantId: '', quantity: '1' }]);
  const [note, setNote] = useState('');
  const [total, setTotal] = useState('');
  const [customer, setCustomer] = useState({ name: '', address: '' });
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (i: number, patch: Partial<Line>) =>
    setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      await api(`/delivery/channels/${channel.id}/orders`, {
        method: 'POST',
        body: {
          externalOrderId: externalOrderId.trim(),
          items: lines
            .filter((l) => l.productId)
            .map((l) => ({
              productId: l.productId,
              variantId: l.variantId || null,
              quantity: Math.max(1, Number(l.quantity) || 1),
            })),
          note: note.trim() || null,
          totalMinor: total ? inputToMinor(total) : null,
          delivery:
            customer.name || customer.address
              ? {
                  customerName: customer.name || null,
                  address: customer.address || null,
                  courier: null,
                }
              : null,
        },
      });
      toast.success('Sipariş alındı.');
      onCreated();
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`${PROVIDER_LABELS[channel.provider]} siparişi gir`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Vazgeç
          </Button>
          <Button loading={busy} onClick={save}>
            Siparişi al
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <p className="text-sm text-muted">
          Platform tabletine düşen siparişi buraya girin; mutfak, stok ve gelir kayıtları normal
          akışla oluşur. Platform sipariş numarası aynı siparişin iki kez girilmesini engeller.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Platform sipariş no" required error={errors.externalOrderId}>
            <Input
              maxLength={120}
              value={externalOrderId}
              onChange={(e) => setExternalOrderId(e.target.value)}
            />
          </FormField>
          <FormField
            label="Platformdaki tutar (₺)"
            optional
            hint="Kampanya/indirim farkını görmek için."
            error={errors.totalMinor}
          >
            <Input inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} />
          </FormField>
        </div>
        <FormField label="Ürünler" required error={errors.items}>
          <div className="grid gap-2">
            {lines.map((l, i) => {
              const p = products.find((x) => x.id === l.productId);
              const err = errors[`items.${i}.productId`] ?? errors[`items.${i}.variantId`];
              return (
                <div key={i} className="grid gap-1">
                  <div className="flex flex-wrap gap-2 sm:flex-nowrap">
                    <Select
                      aria-label="Ürün"
                      value={l.productId}
                      onChange={(e) => set(i, { productId: e.target.value, variantId: '' })}
                    >
                      <option value="">Ürün seçin</option>
                      {products.map((x) => (
                        <option key={x.id} value={x.id} disabled={!x.isAvailable}>
                          {x.name}
                          {x.isAvailable ? '' : ' (satışta değil)'}
                        </option>
                      ))}
                    </Select>
                    {p?.hasVariants ? (
                      <VariantSelect
                        productId={p.id}
                        value={l.variantId}
                        onChange={(v) => set(i, { variantId: v })}
                      />
                    ) : null}
                    <Input
                      aria-label="Adet"
                      inputMode="numeric"
                      className="w-20!"
                      value={l.quantity}
                      onChange={(e) => set(i, { quantity: e.target.value })}
                    />
                    <Button
                      variant="ghost"
                      aria-label="Satırı kaldır"
                      disabled={lines.length === 1}
                      icon={<Trash2 className="size-4" aria-hidden />}
                      onClick={() => setLines(lines.filter((_, j) => j !== i))}
                    />
                  </div>
                  {err ? <p className="text-xs text-danger">{err}</p> : null}
                </div>
              );
            })}
            <div>
              <Button
                size="sm"
                variant="secondary"
                icon={<Plus className="size-4" aria-hidden />}
                onClick={() =>
                  setLines([...lines, { productId: '', variantId: '', quantity: '1' }])
                }
              >
                Ürün ekle
              </Button>
            </div>
          </div>
        </FormField>
        <FormField label="Sipariş notu" optional error={errors.note}>
          <Textarea
            rows={2}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Müşteri adı" optional>
            <Input
              maxLength={120}
              value={customer.name}
              onChange={(e) => setCustomer({ ...customer, name: e.target.value })}
            />
          </FormField>
          <FormField label="Adres" optional>
            <Input
              maxLength={500}
              value={customer.address}
              onChange={(e) => setCustomer({ ...customer, address: e.target.value })}
            />
          </FormField>
        </div>
      </div>
    </Modal>
  );
}
