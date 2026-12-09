'use client';

import { Banknote, CalendarCheck, CircleAlert, Receipt, RotateCcw, Wallet } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { DaySummary } from '@cosmospos/types';
import { useBranches } from '../../../../components/shell/branch-context';
import { useSession } from '../../../../components/session/session-provider';
import { Alert } from '../../../../components/ui/alert';
import { Button } from '../../../../components/ui/button';
import { FormField, Input, Select, Textarea } from '../../../../components/ui/form';
import {
  ErrorState,
  ForbiddenState,
  LoadingRows,
  PageHeader,
  StatCard,
} from '../../../../components/ui/layout';
import { ConfirmDialog, useToast } from '../../../../components/ui/overlay';
import { api } from '../../../../lib/auth-client';
import { todayIn } from '../../../../lib/business-date';
import { PAYMENT_METHOD_LABELS } from '../../../../lib/menu-labels';
import { formatMoney, inputToMinor } from '../../../../lib/money';
import { errorMessage, qs, useApi } from '../../../../lib/use-api';

export default function DayEndPage() {
  const { can } = useSession();
  const toast = useToast();
  const { branches, selected, select } = useBranches();
  const branchId = selected !== 'all' ? selected : (branches[0]?.id ?? null);
  const [date, setDate] = useState(() => todayIn());
  const [counted, setCounted] = useState('');
  const [note, setNote] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const day = useApi<DaySummary>(
    can('payment.view') && branchId && date ? `/branches/${branchId}/day${qs({ date })}` : null,
  );
  useEffect(() => {
    setCounted('');
    setNote('');
  }, [date, branchId]);

  if (!can('payment.view') && !can('day_end.close')) return <ForbiddenState />;

  const s = day.data;
  const m = (v: number) => formatMoney(v, s?.currency ?? 'TRY');
  const countedMinor = inputToMinor(counted);
  const diff = s && countedMinor !== null ? countedMinor - s.expectedCashMinor : null;
  const canClose = Boolean(branchId && can('day_end.close', branchId));

  const close = async () => {
    if (!branchId || countedMinor === null) return;
    setSaving(true);
    try {
      const next = await api<DaySummary>(`/branches/${branchId}/day/close`, {
        method: 'POST',
        body: { date, countedCashMinor: countedMinor, note: note.trim() || null },
      });
      day.setData(() => next);
      setConfirm(false);
      toast.success('Gün sonu alındı.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Gün Sonu"
        description="Günün tahsilat özeti, kasa sayımı ve gün sonu kaydı. Kaydedilen gün sonu değiştirilemez."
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
              onChange={(e) => setDate(e.target.value)}
              className="w-44"
            />
          </div>
        }
      />

      {day.error ? (
        <ErrorState message={day.error.message} onRetry={day.reload} />
      ) : !s ? (
        <LoadingRows rows={6} />
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Brüt tahsilat"
              value={m(s.grossMinor)}
              icon={Wallet}
              hint={`${s.payments.reduce((n, p) => n + p.count, 0)} ödeme`}
            />
            <StatCard label="İadeler" value={m(s.refundMinor)} icon={RotateCcw} tone="danger" />
            <StatCard
              label="Net"
              value={m(s.netMinor)}
              icon={Receipt}
              tone="success"
              hint={s.tipMinor ? `+ ${m(s.tipMinor)} bahşiş` : undefined}
            />
            <StatCard
              label="Kasada olması gereken nakit"
              value={m(s.expectedCashMinor)}
              icon={Banknote}
              tone="info"
              hint="Nakit tahsilat + nakit bahşiş − nakit iade"
            />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-card-lg border border-border bg-surface">
              <h2 className="border-b border-border px-5 py-3 font-semibold">Yönteme göre</h2>
              {s.payments.length === 0 && s.refunds.length === 0 ? (
                <p className="px-5 py-4 text-sm text-muted">Bu gün tahsilat yok.</p>
              ) : (
                <table className="w-full text-sm">
                  <caption className="sr-only">Yönteme göre tahsilat ve iadeler</caption>
                  <thead className="text-left text-xs text-muted">
                    <tr>
                      <th scope="col" className="px-5 py-2 font-medium">
                        Yöntem
                      </th>
                      <th scope="col" className="px-5 py-2 text-right font-medium">
                        Adet
                      </th>
                      <th scope="col" className="px-5 py-2 text-right font-medium">
                        Tahsilat
                      </th>
                      <th scope="col" className="px-5 py-2 text-right font-medium">
                        İade
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {(['cash', 'card_manual', 'other', 'online'] as const)
                      .filter(
                        (k) =>
                          s.payments.some((p) => p.method === k) ||
                          s.refunds.some((r) => r.method === k),
                      )
                      .map((k) => {
                        const p = s.payments.find((x) => x.method === k);
                        const r = s.refunds.find((x) => x.method === k);
                        return (
                          <tr key={k}>
                            <td className="px-5 py-2.5">{PAYMENT_METHOD_LABELS[k]}</td>
                            <td className="px-5 py-2.5 text-right tabular-nums">{p?.count ?? 0}</td>
                            <td className="px-5 py-2.5 text-right tabular-nums">
                              {m(p?.amountMinor ?? 0)}
                              {p?.tipMinor ? (
                                <div className="text-xs text-muted">+ {m(p.tipMinor)} bahşiş</div>
                              ) : null}
                            </td>
                            <td className="px-5 py-2.5 text-right tabular-nums text-danger">
                              {r ? `−${m(r.amountMinor)}` : '—'}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              )}
              <dl className="grid grid-cols-2 gap-3 border-t border-border px-5 py-4 text-sm">
                <div>
                  <dt className="text-muted">İndirimler</dt>
                  <dd className="font-medium tabular-nums">{m(s.discountMinor)}</dd>
                </div>
                <div>
                  <dt className="text-muted">İptal edilen satır</dt>
                  <dd className="font-medium tabular-nums">{s.voidedLines}</dd>
                </div>
                <div>
                  <dt className="text-muted">Sipariş</dt>
                  <dd className="font-medium tabular-nums">{s.orders.total}</dd>
                </div>
                <div>
                  <dt className="text-muted">İptal / ret</dt>
                  <dd className="font-medium tabular-nums">{s.orders.cancelled}</dd>
                </div>
              </dl>
            </section>

            <section className="rounded-card-lg border border-border bg-surface p-5">
              <h2 className="mb-4 flex items-center gap-2 font-semibold">
                <CalendarCheck className="size-5 text-primary" aria-hidden /> Kasa sayımı
              </h2>
              {s.closure ? (
                <div className="space-y-3 text-sm">
                  <Alert tone="success" title="Gün sonu alındı">
                    {new Date(s.closure.closedAt).toLocaleString('tr-TR', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })}
                    {s.closure.closedBy ? ` · ${s.closure.closedBy}` : ''}
                  </Alert>
                  <dl className="grid grid-cols-2 gap-3">
                    <div>
                      <dt className="text-muted">Sayılan nakit</dt>
                      <dd className="font-semibold tabular-nums">
                        {m(s.closure.countedCashMinor)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">Fark</dt>
                      <dd
                        className={`font-semibold tabular-nums ${s.closure.differenceMinor === 0 ? '' : s.closure.differenceMinor > 0 ? 'text-success' : 'text-danger'}`}
                      >
                        {s.closure.differenceMinor > 0 ? '+' : ''}
                        {m(s.closure.differenceMinor)}
                      </dd>
                    </div>
                  </dl>
                  {s.closure.note ? <p className="text-muted">Not: {s.closure.note}</p> : null}
                </div>
              ) : canClose ? (
                <div className="space-y-4">
                  {s.openChecks > 0 ? (
                    <Alert tone="warning" title={`${s.openChecks} açık adisyon var`}>
                      Gün sonu alınabilir; açık adisyonların ödemeleri alındığı günün kaydına girer.
                    </Alert>
                  ) : null}
                  <FormField
                    label="Kasada sayılan nakit"
                    required
                    hint={
                      diff !== null
                        ? diff === 0
                          ? 'Kasa tutuyor.'
                          : `Fark: ${diff > 0 ? '+' : ''}${m(diff)} (${diff > 0 ? 'fazla' : 'eksik'})`
                        : `Beklenen: ${m(s.expectedCashMinor)}`
                    }
                  >
                    <Input
                      inputMode="decimal"
                      value={counted}
                      onChange={(e) => setCounted(e.target.value)}
                    />
                  </FormField>
                  <FormField label="Not" optional>
                    <Textarea
                      rows={2}
                      maxLength={500}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="ör. Bozuk para eksik"
                    />
                  </FormField>
                  <Button
                    block
                    size="lg"
                    disabled={countedMinor === null}
                    onClick={() => setConfirm(true)}
                  >
                    Gün sonunu al
                  </Button>
                </div>
              ) : (
                <p className="flex items-center gap-2 text-sm text-muted">
                  <CircleAlert className="size-4" aria-hidden /> Bu gün için gün sonu henüz
                  alınmadı.
                </p>
              )}
            </section>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Gün sonu kaydedilsin mi?"
        description={
          s && countedMinor !== null
            ? `Sayılan nakit ${m(countedMinor)}, beklenen ${m(s.expectedCashMinor)}. Kayıt sonradan değiştirilemez.`
            : undefined
        }
        confirmLabel="Kaydet"
        tone="primary"
        loading={saving}
        onConfirm={close}
      />
    </>
  );
}
