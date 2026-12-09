'use client';

import { Check, X } from 'lucide-react';
import { useState } from 'react';
import type { OrderDetail } from '@cosmospos/types';
import { canTransitionOrder } from '@cosmospos/shared';
import { useSession } from '../session/session-provider';
import { Alert } from '../ui/alert';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { FormField, Textarea } from '../ui/form';
import { LoadingRows, ErrorState } from '../ui/layout';
import { ConfirmDialog, Drawer, useToast } from '../ui/overlay';
import { api } from '../../lib/auth-client';
import {
  ORDER_SOURCE_LABELS,
  ORDER_STATUS_LABELS,
  ORDER_STATUS_TONES,
  STATION_LABELS,
} from '../../lib/menu-labels';
import { formatMoney, formatPercentBps } from '../../lib/money';
import { errorMessage, useApi } from '../../lib/use-api';

const timeFmt = new Intl.DateTimeFormat('tr-TR', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});
const dateFmt = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short' });

const ACTOR = {
  user: 'Personel',
  customer: 'Müşteri (QR)',
  system: 'Sistem',
  webhook: 'Ödeme sağlayıcı',
} as const;

export function OrderDrawer({
  orderId,
  onClose,
  onChanged,
}: {
  orderId: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { can } = useSession();
  const toast = useToast();
  const order = useApi<OrderDetail>(`/orders/${orderId}`);
  const [stop, setStop] = useState<'reject' | 'cancel' | null>(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const o = order.data;
  const canAccept =
    !!o &&
    canTransitionOrder(o.status, 'accepted') &&
    (can('kitchen.process', o.branchId) || can('order.update', o.branchId));
  const canReject = !!o && canTransitionOrder(o.status, 'rejected') && canAccept;
  const canCancel =
    !!o && canTransitionOrder(o.status, 'cancelled') && can('order.cancel', o.branchId);

  async function act(body: { action: 'accept' } | { action: 'reject' | 'cancel'; reason: string }) {
    setBusy(true);
    try {
      await api(`/orders/${orderId}/actions`, { method: 'POST', body });
      toast.success(
        body.action === 'accept'
          ? 'Sipariş onaylandı.'
          : body.action === 'reject'
            ? 'Sipariş reddedildi.'
            : 'Sipariş iptal edildi.',
      );
      setStop(null);
      setReason('');
      await order.reload();
      onChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer
      open
      onClose={onClose}
      title={o ? `Sipariş #${o.orderNumber}` : 'Sipariş'}
      description={
        o
          ? `${o.table ? `Masa ${o.table.number}` : 'Masasız'} · ${ORDER_SOURCE_LABELS[o.source]}${
              o.createdByName ? ` · ${o.createdByName}` : ''
            }`
          : undefined
      }
      footer={
        o && (canAccept || canCancel) ? (
          <div className="flex flex-wrap justify-end gap-2">
            {canCancel ? (
              <Button variant="ghost" onClick={() => setStop('cancel')} disabled={busy}>
                İptal et
              </Button>
            ) : null}
            {canReject ? (
              <Button
                variant="secondary"
                icon={<X className="size-4" aria-hidden />}
                onClick={() => setStop('reject')}
                disabled={busy}
              >
                Reddet
              </Button>
            ) : null}
            {canAccept ? (
              <Button
                icon={<Check className="size-4" aria-hidden />}
                loading={busy && !stop}
                onClick={() => void act({ action: 'accept' })}
              >
                Onayla
              </Button>
            ) : null}
          </div>
        ) : undefined
      }
    >
      {order.error ? (
        <ErrorState message={order.error.message} onRetry={order.reload} />
      ) : !o ? (
        <LoadingRows rows={6} />
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={ORDER_STATUS_TONES[o.status]}>{ORDER_STATUS_LABELS[o.status]}</Badge>
            <span className="text-sm text-muted">{dateFmt.format(new Date(o.createdAt))}</span>
          </div>
          {o.status === 'pending_acceptance' ? (
            <Alert tone="warning">
              QR ile gelen bu sipariş onay bekliyor. Onaylanınca mutfağa düşer.
            </Alert>
          ) : null}
          {o.cancelReason ? <Alert tone="danger">Gerekçe: {o.cancelReason}</Alert> : null}
          {o.customerNote ? (
            <div className="rounded-card border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
              <span className="font-semibold">Sipariş notu:</span> {o.customerNote}
            </div>
          ) : null}

          <section>
            <h3 className="mb-2 font-semibold">Ürünler</h3>
            <ul className="divide-y divide-border rounded-card border border-border">
              {o.items.map((i) => (
                <li key={i.id} className="flex gap-3 px-4 py-3">
                  <span className="w-8 shrink-0 text-right font-semibold tabular-nums">
                    {i.quantity}×
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {i.productName}
                      {i.variantName ? (
                        <span className="text-muted"> · {i.variantName}</span>
                      ) : null}
                    </p>
                    {i.modifiers.filter((m) => m.action === 'add').length > 0 ? (
                      <p className="text-sm text-muted">
                        +{' '}
                        {i.modifiers
                          .filter((m) => m.action === 'add')
                          .map((m) => m.name)
                          .join(', ')}
                      </p>
                    ) : null}
                    {i.modifiers.some((m) => m.action === 'remove') ? (
                      <p className="text-sm font-medium text-danger">
                        −{' '}
                        {i.modifiers
                          .filter((m) => m.action === 'remove')
                          .map((m) => m.name)
                          .join(', ')}
                      </p>
                    ) : null}
                    {i.note ? <p className="text-sm italic text-muted">“{i.note}”</p> : null}
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      <Badge tone="neutral">{STATION_LABELS[i.stationType]}</Badge>
                      {i.status !== 'accepted' && i.status !== 'pending' ? (
                        <Badge
                          tone={
                            i.status === 'cancelled' || i.status === 'rejected' ? 'danger' : 'info'
                          }
                        >
                          {ORDER_STATUS_LABELS[i.status] ?? i.status}
                        </Badge>
                      ) : null}
                      {i.allergenCodes.length > 0 ? (
                        <Badge tone="warning">{i.allergenCodes.length} alerjen</Badge>
                      ) : null}
                    </div>
                  </div>
                  <span className="shrink-0 text-right text-sm font-medium tabular-nums">
                    {formatMoney(i.lineTotalMinor, o.currency)}
                    <span className="block text-xs font-normal text-muted">
                      KDV {formatPercentBps(i.taxRateBps)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            <dl className="mt-3 space-y-1 text-sm">
              <div className="flex justify-between text-muted">
                <dt>İçerdiği KDV</dt>
                <dd className="tabular-nums">{formatMoney(o.taxMinor, o.currency)}</dd>
              </div>
              <div className="flex justify-between text-base font-semibold">
                <dt>Toplam</dt>
                <dd className="tabular-nums">{formatMoney(o.totalMinor, o.currency)}</dd>
              </div>
            </dl>
          </section>

          <section>
            <h3 className="mb-3 font-semibold">Durum geçmişi</h3>
            <ol className="relative space-y-4 border-l border-border pl-5">
              {o.history.map((h) => (
                <li key={h.id} className="relative">
                  <span
                    className="absolute -left-[25px] top-1 size-2.5 rounded-full bg-primary ring-4 ring-surface"
                    aria-hidden
                  />
                  <p className="text-sm font-medium">
                    {ORDER_STATUS_LABELS[h.toStatus] ?? h.toStatus}
                  </p>
                  <p className="text-xs text-muted">
                    {timeFmt.format(new Date(h.createdAt))} · {h.actorName ?? ACTOR[h.actorType]}
                    {h.reason ? ` · ${h.reason}` : ''}
                  </p>
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}

      <ConfirmDialog
        open={stop !== null}
        onClose={() => {
          setStop(null);
          setReasonError(null);
        }}
        onConfirm={() => {
          if (reason.trim().length < 3) {
            setReasonError('Gerekçe en az 3 karakter olmalı.');
            return;
          }
          void act({ action: stop!, reason: reason.trim() });
        }}
        title={stop === 'reject' ? 'Sipariş reddedilsin mi?' : 'Sipariş iptal edilsin mi?'}
        description="Ürünler adisyondan düşülür. Bu işlem geri alınamaz ve gerekçesiyle kaydedilir."
        confirmLabel={stop === 'reject' ? 'Reddet' : 'İptal et'}
        loading={busy}
      >
        <FormField label="Gerekçe" required error={reasonError}>
          <Textarea
            value={reason}
            maxLength={280}
            rows={3}
            onChange={(e) => {
              setReason(e.target.value);
              setReasonError(null);
            }}
            placeholder={stop === 'reject' ? 'ör. Ürün tükendi' : 'ör. Müşteri vazgeçti'}
          />
        </FormField>
      </ConfirmDialog>
    </Drawer>
  );
}
