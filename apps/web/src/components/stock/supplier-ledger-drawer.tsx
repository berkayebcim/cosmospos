'use client';

import { Ban } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { SupplierLedger, SupplierTransactionType } from '@cosmospos/types';
import { api } from '../../lib/auth-client';
import { todayIn } from '../../lib/business-date';
import { PAYMENT_METHOD_LABELS } from '../../lib/menu-labels';
import { formatMoney, inputToMinor } from '../../lib/money';
import { errorMessage, fieldErrors, qs, useApi } from '../../lib/use-api';
import { Alert } from '../ui/alert';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Segmented } from '../ui/data';
import { Checkbox, FormField, Input, Select, Textarea } from '../ui/form';
import { LoadingRows } from '../ui/layout';
import { Drawer, Modal, useToast } from '../ui/overlay';

/**
 * Supplier current account: invoices (debt) and payments, running balance and
 * overdue debt. Entries are never deleted; a wrong entry is voided with a reason.
 */
export function SupplierLedgerDrawer({
  supplierId,
  canRecord,
  onClose,
  onChanged,
}: {
  supplierId: string | null;
  canRecord: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const toast = useToast();
  const [showVoided, setShowVoided] = useState(false);
  const ledger = useApi<SupplierLedger>(
    supplierId
      ? `/suppliers/${supplierId}/ledger${qs({ includeVoided: showVoided || undefined })}`
      : null,
  );
  const [type, setType] = useState<SupplierTransactionType>('invoice');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIn());
  const [due, setDue] = useState('');
  const [method, setMethod] = useState('');
  const [reference, setReference] = useState('');
  const [description, setDescription] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [voiding, setVoiding] = useState<{ id: string; reason: string } | null>(null);

  const reset = () => {
    setAmount('');
    setDate(todayIn());
    setDue('');
    setMethod('');
    setReference('');
    setDescription('');
    setErrors({});
  };
  useEffect(() => {
    reset();
    setShowVoided(false);
  }, [supplierId]);

  const save = async () => {
    if (!supplierId) return;
    setSaving(true);
    setErrors({});
    try {
      await api(`/suppliers/${supplierId}/transactions`, {
        method: 'POST',
        body: {
          type,
          amountMinor: inputToMinor(amount) ?? 0,
          occurredOn: date,
          dueOn: type === 'invoice' && due ? due : null,
          method: type === 'payment' && method ? method : null,
          reference,
          description,
        },
      });
      toast.success(type === 'invoice' ? 'Fatura işlendi.' : 'Ödeme işlendi.');
      reset();
      void ledger.reload();
      onChanged();
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const doVoid = async () => {
    if (!voiding) return;
    try {
      await api(`/supplier-transactions/${voiding.id}/void`, {
        method: 'POST',
        body: { reason: voiding.reason },
      });
      toast.success('Kayıt iptal edildi.');
      setVoiding(null);
      void ledger.reload();
      onChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const d = ledger.data;
  return (
    <Drawer
      open={supplierId !== null}
      onClose={onClose}
      title={d ? `Cari hesap · ${d.supplier.name}` : 'Cari hesap'}
      description="Tedarikçi faturaları borcu artırır, ödemeler azaltır. Kayıtlar silinmez; hatalı kayıt gerekçeyle iptal edilir."
    >
      {ledger.error ? (
        <Alert tone="danger">{ledger.error.message}</Alert>
      ) : !d ? (
        <LoadingRows rows={4} />
      ) : (
        <div className="space-y-6">
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ['Fatura', d.invoicedMinor],
              ['Ödenen', d.paidMinor],
              ['Bakiye', d.balanceMinor],
              ['Vadesi geçen', d.overdueMinor],
            ].map(([label, v]) => (
              <div key={label} className="rounded-card border border-border p-3">
                <dt className="text-xs text-muted">{label}</dt>
                <dd
                  className={`text-base font-semibold tabular-nums ${label === 'Vadesi geçen' && Number(v) > 0 ? 'text-danger' : ''}`}
                >
                  {formatMoney(Number(v))}
                </dd>
              </div>
            ))}
          </dl>
          {d.balanceMinor < 0 ? (
            <Alert tone="info">Tedarikçide {formatMoney(-d.balanceMinor)} alacağınız var.</Alert>
          ) : null}

          {canRecord ? (
            <section className="space-y-3 rounded-card border border-border p-4">
              <Segmented
                label="Kayıt türü"
                value={type}
                onChange={setType}
                options={[
                  { value: 'invoice', label: 'Fatura (borç)' },
                  { value: 'payment', label: 'Ödeme' },
                ]}
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label="Tutar (₺)" required error={errors.amountMinor}>
                  <Input
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </FormField>
                <FormField label="Tarih" required error={errors.occurredOn}>
                  <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                </FormField>
                {type === 'invoice' ? (
                  <FormField
                    label="Vade"
                    optional
                    error={errors.dueOn}
                    hint="Boşsa fatura tarihinde vadeli sayılır."
                  >
                    <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
                  </FormField>
                ) : (
                  <FormField label="Ödeme yöntemi" optional error={errors.method}>
                    <Select value={method} onChange={(e) => setMethod(e.target.value)}>
                      <option value="">—</option>
                      {Object.entries(PAYMENT_METHOD_LABELS).map(([k, l]) => (
                        <option key={k} value={k}>
                          {l}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                )}
                <FormField label="Belge no" optional error={errors.reference}>
                  <Input
                    value={reference}
                    maxLength={80}
                    onChange={(e) => setReference(e.target.value)}
                  />
                </FormField>
              </div>
              <FormField label="Açıklama" required error={errors.description}>
                <Input
                  value={description}
                  maxLength={280}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={
                    type === 'invoice' ? 'ör. Haftalık et alımı' : 'ör. Havale ile ödeme'
                  }
                />
              </FormField>
              <p className="text-xs text-muted">
                Cari hesap borç takibidir; kâr raporundaki gider ve malzeme maliyetini değiştirmez.
              </p>
              <div className="flex justify-end">
                <Button loading={saving} onClick={save}>
                  Kaydet
                </Button>
              </div>
            </section>
          ) : null}

          <section>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Hareketler</h3>
              <Checkbox
                label="İptal edilenleri göster"
                checked={showVoided}
                onChange={(e) => setShowVoided(e.target.checked)}
              />
            </div>
            {d.transactions.length === 0 ? (
              <p className="text-sm text-muted">Henüz kayıt yok.</p>
            ) : (
              <ul className="divide-y divide-border rounded-card border border-border">
                {d.transactions.map((t) => (
                  <li
                    key={t.id}
                    className={`flex items-start gap-3 p-3 ${t.voided ? 'opacity-60' : ''}`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={t.type === 'invoice' ? 'warning' : 'success'}>
                          {t.type === 'invoice' ? 'Fatura' : 'Ödeme'}
                        </Badge>
                        <span className="text-sm font-medium">{t.description}</span>
                        {t.voided ? <Badge tone="neutral">İptal</Badge> : null}
                      </div>
                      <div className="mt-1 text-xs text-muted">
                        {t.occurredOn}
                        {t.dueOn ? ` · vade ${t.dueOn}` : ''}
                        {t.method ? ` · ${PAYMENT_METHOD_LABELS[t.method] ?? t.method}` : ''}
                        {t.reference ? ` · ${t.reference}` : ''}
                        {t.createdBy ? ` · ${t.createdBy}` : ''}
                      </div>
                      {t.voided ? (
                        <div className="mt-1 text-xs text-muted">
                          İptal gerekçesi: {t.voided.reason}
                        </div>
                      ) : null}
                    </div>
                    <div className="text-right">
                      <div
                        className={`text-sm font-semibold tabular-nums ${t.voided ? 'line-through' : ''}`}
                      >
                        {t.type === 'invoice' ? '+' : '−'}
                        {formatMoney(t.amountMinor)}
                      </div>
                      {t.balanceMinor !== null ? (
                        <div className="text-xs text-muted tabular-nums">
                          Bakiye {formatMoney(t.balanceMinor)}
                        </div>
                      ) : null}
                      {canRecord && !t.voided ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={<Ban className="size-4" aria-hidden />}
                          onClick={() => setVoiding({ id: t.id, reason: '' })}
                        >
                          İptal et
                        </Button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      <Modal
        open={voiding !== null}
        onClose={() => setVoiding(null)}
        title="Kaydı iptal et"
        description="Kayıt silinmez; iptal edildi olarak işaretlenir ve bakiyeden düşülür."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setVoiding(null)}>
              Vazgeç
            </Button>
            <Button
              variant="danger"
              disabled={(voiding?.reason.trim().length ?? 0) < 3}
              onClick={doVoid}
            >
              İptal et
            </Button>
          </div>
        }
      >
        <FormField label="Gerekçe" required>
          <Textarea
            value={voiding?.reason ?? ''}
            maxLength={280}
            onChange={(e) => setVoiding((v) => (v ? { ...v, reason: e.target.value } : v))}
          />
        </FormField>
      </Modal>
    </Drawer>
  );
}
