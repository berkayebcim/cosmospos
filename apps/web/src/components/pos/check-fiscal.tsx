'use client';

import { Printer } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { CheckDetail, CheckFiscalView, FiscalReceiptView } from '@cosmospos/types';
import { useSession } from '../session/session-provider';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { FormField, Input, Select } from '../ui/form';
import { Modal, useToast } from '../ui/overlay';
import { api } from '../../lib/auth-client';
import { formatMoney } from '../../lib/money';
import { errorMessage, fieldErrors, useApi } from '../../lib/use-api';

const STATUS: Record<
  FiscalReceiptView['status'],
  { label: string; tone: 'success' | 'warning' | 'neutral' | 'danger' | 'info' }
> = {
  queued: { label: 'Sırada', tone: 'info' },
  sending: { label: 'Yazar kasada', tone: 'info' },
  printed: { label: 'Basıldı', tone: 'success' },
  failed: { label: 'Basılamadı', tone: 'danger' },
  unknown: { label: 'Sonuç bilinmiyor', tone: 'warning' },
};

/**
 * Printing a paid check on the branch's cash register (ÖKC). Only shown when the branch
 * has a register whose bridge is paired, or when the check already has a receipt.
 */
export function CheckFiscal({ check }: { check: CheckDetail }) {
  const { can } = useSession();
  const toast = useToast();
  const state = useApi<CheckFiscalView>(`/checks/${check.id}/fiscal`);
  const [deviceId, setDeviceId] = useState('');
  const [busy, setBusy] = useState(false);
  const [resolving, setResolving] = useState<FiscalReceiptView | null>(null);
  const v = state.data;
  const reload = state.reload;
  const pending = v?.receipts.some((r) => r.status === 'queued' || r.status === 'sending');

  // Follow a receipt until the register answers.
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(() => void reload(), 4000);
    return () => clearInterval(t);
  }, [pending, reload]);
  useEffect(() => {
    const first = v?.devices.find((d) => d.online) ?? v?.devices[0];
    if (first && !v?.devices.some((d) => d.id === deviceId)) setDeviceId(first.id);
  }, [v, deviceId]);

  if (!v || (v.devices.length === 0 && v.receipts.length === 0)) return null;
  const live = v.receipts.find((r) => r.status !== 'failed');
  const paid = check.status === 'paid' || check.status === 'closed';
  const selected = v.devices.find((d) => d.id === deviceId);
  const mayPrint = can('payment.collect', check.branch.id);

  const send = async () => {
    setBusy(true);
    try {
      const next = await api<CheckFiscalView>(`/checks/${check.id}/fiscal`, {
        method: 'POST',
        body: { deviceId },
      });
      state.setData(() => next);
      toast.success('Adisyon yazar kasaya gönderildi.');
    } catch (err) {
      toast.error(errorMessage(err));
      void state.reload();
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-labelledby="fiscal-title"
      className="rounded-card-lg border border-border bg-surface"
    >
      <h3 id="fiscal-title" className="border-b border-border px-4 py-3 font-semibold">
        Mali fiş (yazar kasa)
      </h3>
      {v.receipts.length ? (
        <ul className="divide-y divide-border">
          {v.receipts.map((r) => (
            <li
              key={r.id}
              className="flex flex-wrap items-start justify-between gap-2 px-4 py-3 text-sm"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={STATUS[r.status].tone} dot>
                    {STATUS[r.status].label}
                  </Badge>
                  <span className="tabular-nums">{formatMoney(r.totalMinor, check.currency)}</span>
                  <span className="text-muted">· {r.device.name}</span>
                </div>
                {r.fiscalNo ? (
                  <p className="mt-1 text-xs text-muted">
                    Fiş no {r.fiscalNo}
                    {r.zNo ? ` · Z no ${r.zNo}` : ''}
                  </p>
                ) : null}
                {r.errorMessage ? (
                  <p className="mt-1 text-xs text-danger">{r.errorMessage}</p>
                ) : null}
              </div>
              {r.status === 'unknown' && can('payment.refund', check.branch.id) ? (
                <Button size="sm" variant="secondary" onClick={() => setResolving(r)}>
                  Sonucu gir
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {!live && paid && mayPrint && v.devices.length ? (
        <div className="flex flex-wrap items-end gap-2 border-t border-border px-4 py-3 first:border-t-0">
          {v.devices.length > 1 ? (
            <FormField label="Yazar kasa" className="min-w-40 flex-1">
              <Select value={deviceId} onChange={(e) => setDeviceId(e.target.value)}>
                {v.devices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                    {d.online ? '' : ' (çevrim dışı)'}
                  </option>
                ))}
              </Select>
            </FormField>
          ) : null}
          <Button
            loading={busy}
            disabled={!selected?.online}
            icon={<Printer className="size-4" aria-hidden />}
            onClick={() => void send()}
          >
            Yazar kasaya gönder
          </Button>
          {selected && !selected.online ? (
            <p className="w-full text-xs text-muted">
              {selected.name} bağlantısı çevrim dışı; köprü programının çalıştığını kontrol edin.
            </p>
          ) : null}
        </div>
      ) : null}
      {!live && !paid && v.devices.length ? (
        <p className="px-4 py-3 text-sm text-muted">
          Hesabın tamamı ödenince adisyon yazar kasaya gönderilebilir.
        </p>
      ) : null}
      {resolving ? (
        <ResolveModal
          receipt={resolving}
          onClose={() => setResolving(null)}
          onDone={(next) => {
            state.setData(() => next);
            setResolving(null);
          }}
        />
      ) : null}
    </section>
  );
}

function ResolveModal({
  receipt,
  onClose,
  onDone,
}: {
  receipt: FiscalReceiptView;
  onClose: () => void;
  onDone: (next: CheckFiscalView) => void;
}) {
  const toast = useToast();
  const [fiscalNo, setFiscalNo] = useState('');
  const [busy, setBusy] = useState<'printed' | 'failed' | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const submit = async (outcome: 'printed' | 'failed') => {
    setBusy(outcome);
    setErrors({});
    try {
      onDone(
        await api<CheckFiscalView>(`/fiscal-receipts/${receipt.id}/resolve`, {
          method: 'POST',
          body: outcome === 'printed' ? { outcome, fiscalNo: fiscalNo.trim() } : { outcome },
        }),
      );
      toast.success('Fişin sonucu kaydedildi.');
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Fiş basıldı mı?"
      footer={
        <>
          <Button
            variant="secondary"
            loading={busy === 'failed'}
            onClick={() => void submit('failed')}
          >
            Basılmadı
          </Button>
          <Button loading={busy === 'printed'} onClick={() => void submit('printed')}>
            Basıldı
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <p className="text-sm text-muted">
          {receipt.device.name} yanıt vermedi. Cihazın son fişine bakın: basıldıysa fiş numarasını
          girin. “Basılmadı” derseniz adisyon yeniden gönderilebilir; yanlış seçim çift fişe yol
          açar.
        </p>
        <FormField label="Fiş no" error={errors.fiscalNo}>
          <Input value={fiscalNo} onChange={(e) => setFiscalNo(e.target.value)} />
        </FormField>
      </div>
    </Modal>
  );
}
