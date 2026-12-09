'use client';

import { Ban, Plus, Receipt } from 'lucide-react';
import { useState } from 'react';
import type { ExpenseList, ExpenseView, SupplierView } from '@cosmospos/types';
import { useBranches } from '../../../../components/shell/branch-context';
import { useSession } from '../../../../components/session/session-provider';
import { Badge } from '../../../../components/ui/badge';
import { Button } from '../../../../components/ui/button';
import { DataTable, Segmented } from '../../../../components/ui/data';
import { FormField, Input, Select, Textarea } from '../../../../components/ui/form';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingRows,
  PageHeader,
  StatCard,
} from '../../../../components/ui/layout';
import { ConfirmDialog, Modal, useToast } from '../../../../components/ui/overlay';
import { api } from '../../../../lib/auth-client';
import { todayIn } from '../../../../lib/business-date';
import { EXPENSE_CATEGORY_LABELS } from '../../../../lib/menu-labels';
import { formatMoney, inputToMinor } from '../../../../lib/money';
import { errorMessage, fieldErrors, qs, useApi } from '../../../../lib/use-api';

const monthStart = (d: string) => `${d.slice(0, 7)}-01`;

export default function ExpensesPage() {
  const { can, hasModule } = useSession();
  const toast = useToast();
  const { branches } = useBranches();
  const [from, setFrom] = useState(() => monthStart(todayIn()));
  const [to, setTo] = useState(() => todayIn());
  const [showVoided, setShowVoided] = useState<'live' | 'all'>('live');
  const [adding, setAdding] = useState(false);
  const [voiding, setVoiding] = useState<ExpenseView | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [form, setForm] = useState({
    branchId: '',
    category: 'rent',
    description: '',
    amount: '',
    incurredOn: todayIn(),
    supplierId: '',
    reference: '',
  });

  const list = useApi<ExpenseList>(
    can('report.financial')
      ? `/expenses${qs({ from, to, includeVoided: showVoided === 'all' || undefined })}`
      : null,
  );
  const suppliers = useApi<SupplierView[]>(
    adding && can('stock.view') && hasModule('module.stock') ? '/suppliers' : null,
  );
  const manage = can('expense.manage');

  if (!can('report.financial')) return <ForbiddenState />;

  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      await api('/expenses', {
        method: 'POST',
        body: {
          branchId: form.branchId || null,
          category: form.category,
          description: form.description,
          amountMinor: inputToMinor(form.amount) ?? 0,
          incurredOn: form.incurredOn,
          supplierId: form.supplierId || null,
          reference: form.reference || null,
        },
      });
      toast.success('Gider kaydedildi.');
      setAdding(false);
      void list.reload();
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const doVoid = async () => {
    if (!voiding) return;
    setBusy(true);
    try {
      await api(`/expenses/${voiding.id}/void`, {
        method: 'POST',
        body: { reason: voidReason.trim() },
      });
      toast.success('Gider iptal edildi.');
      setVoiding(null);
      void list.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <>
      <PageHeader
        title="Giderler"
        description="Kira, fatura, maaş gibi işletme giderleri. Malzeme alımları Stok › Tedarik girişi ile kaydedilir ve raporda ayrıca görünür."
        actions={
          manage ? (
            <Button
              icon={<Plus className="size-4" aria-hidden />}
              onClick={() => {
                setForm({
                  branchId: branches.length === 1 ? branches[0]!.id : '',
                  category: 'rent',
                  description: '',
                  amount: '',
                  incurredOn: todayIn(),
                  supplierId: '',
                  reference: '',
                });
                setErrors({});
                setAdding(true);
              }}
            >
              Gider ekle
            </Button>
          ) : null
        }
      />
      <div className="mb-5 flex flex-wrap items-center gap-3" role="group" aria-label="Filtreler">
        <Input
          type="date"
          aria-label="Başlangıç"
          value={from}
          max={to}
          onChange={(e) => setFrom(e.target.value)}
          className="w-40!"
        />
        <Input
          type="date"
          aria-label="Bitiş"
          value={to}
          min={from}
          max={todayIn()}
          onChange={(e) => setTo(e.target.value)}
          className="w-40!"
        />
        <Segmented
          label="İptal edilenler"
          value={showVoided}
          onChange={setShowVoided}
          options={[
            { value: 'live', label: 'Geçerli' },
            { value: 'all', label: 'İptaller dahil' },
          ]}
        />
      </div>
      {list.data ? (
        <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <StatCard
            label="Toplam gider"
            value={formatMoney(list.data.totalMinor)}
            icon={Receipt}
            tone="warning"
          />
          {list.data.byCategory.slice(0, 2).map((c) => (
            <StatCard
              key={c.category}
              label={EXPENSE_CATEGORY_LABELS[c.category]!}
              value={formatMoney(c.amountMinor)}
              icon={Receipt}
              tone="info"
            />
          ))}
        </div>
      ) : null}
      <div className="rounded-card-lg border border-border bg-surface">
        {list.error ? (
          <ErrorState message={list.error.message} onRetry={list.reload} />
        ) : !list.data ? (
          <div className="px-6 py-4">
            <LoadingRows rows={6} />
          </div>
        ) : list.data.items.length === 0 ? (
          <EmptyState
            icon={Receipt}
            title="Bu aralıkta gider yok"
            description="Kira, fatura, maaş gibi giderleri girdiğinizde raporda kârdan düşülür."
          />
        ) : (
          <DataTable<ExpenseView>
            caption="Giderler"
            rows={list.data.items}
            rowKey={(e) => e.id}
            columns={[
              {
                key: 'date',
                header: 'Tarih',
                cell: (e) =>
                  new Date(`${e.incurredOn}T12:00:00Z`).toLocaleDateString('tr-TR', {
                    timeZone: 'UTC',
                  }),
              },
              {
                key: 'desc',
                header: 'Açıklama',
                cell: (e) => (
                  <div className={e.voided ? 'opacity-60' : ''}>
                    <div className={`font-medium ${e.voided ? 'line-through' : ''}`}>
                      {e.description}
                    </div>
                    <div className="text-xs text-muted">
                      {EXPENSE_CATEGORY_LABELS[e.category]}
                      {e.supplier ? ` · ${e.supplier.name}` : ''}
                      {e.reference ? ` · ${e.reference}` : ''}
                      {e.voided ? ` · iptal: ${e.voided.reason}` : ''}
                    </div>
                  </div>
                ),
              },
              {
                key: 'branch',
                header: 'Şube',
                hideOnMobile: true,
                cell: (e) => e.branch?.name ?? 'İşletme geneli',
              },
              { key: 'by', header: 'Giren', hideOnMobile: true, cell: (e) => e.createdBy ?? '—' },
              {
                key: 'amount',
                header: 'Tutar',
                numeric: true,
                cell: (e) =>
                  e.voided ? (
                    <Badge tone="neutral">İptal</Badge>
                  ) : (
                    <span className="font-semibold">{formatMoney(e.amountMinor)}</span>
                  ),
              },
              ...(manage
                ? [
                    {
                      key: 'void',
                      header: '',
                      cell: (e: ExpenseView) =>
                        e.voided ? null : (
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={<Ban className="size-4" aria-hidden />}
                            onClick={() => {
                              setVoidReason('');
                              setVoiding(e);
                            }}
                          >
                            İptal
                          </Button>
                        ),
                    },
                  ]
                : []),
            ]}
          />
        )}
      </div>

      <Modal
        open={adding}
        onClose={() => setAdding(false)}
        title="Gider ekle"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setAdding(false)}>
              Vazgeç
            </Button>
            <Button loading={busy} onClick={save}>
              Kaydet
            </Button>
          </div>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Kategori" required error={errors.category}>
            <Select value={form.category} onChange={set('category')}>
              {Object.entries(EXPENSE_CATEGORY_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Tutar (₺)" required error={errors.amountMinor}>
            <Input inputMode="decimal" value={form.amount} onChange={set('amount')} />
          </FormField>
          <div className="sm:col-span-2">
            <FormField label="Açıklama" required error={errors.description}>
              <Textarea
                rows={2}
                maxLength={280}
                value={form.description}
                onChange={set('description')}
                placeholder="ör. Aralık ayı kirası"
              />
            </FormField>
          </div>
          <FormField label="Tarih" required error={errors.incurredOn}>
            <Input
              type="date"
              max={todayIn()}
              value={form.incurredOn}
              onChange={set('incurredOn')}
            />
          </FormField>
          <FormField label="Şube" error={errors.branchId}>
            <Select value={form.branchId} onChange={set('branchId')}>
              <option value="">İşletme geneli</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Tedarikçi / firma" optional error={errors.supplierId}>
            <Select value={form.supplierId} onChange={set('supplierId')}>
              <option value="">—</option>
              {(suppliers.data ?? [])
                .filter((s) => s.isActive)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </Select>
          </FormField>
          <FormField label="Belge no" optional error={errors.reference}>
            <Input
              maxLength={80}
              value={form.reference}
              onChange={set('reference')}
              placeholder="ör. fatura no"
            />
          </FormField>
        </div>
      </Modal>

      <ConfirmDialog
        open={voiding !== null}
        onClose={() => setVoiding(null)}
        title="Gider iptal edilsin mi?"
        description="Kayıt silinmez; iptal olarak işaretlenir ve rapordan çıkarılır."
        confirmLabel="İptal et"
        loading={busy}
        onConfirm={doVoid}
      >
        <FormField label="Gerekçe" required>
          <Textarea
            rows={2}
            maxLength={280}
            value={voidReason}
            onChange={(e) => setVoidReason(e.target.value)}
            placeholder="ör. Çift giriş"
          />
        </FormField>
      </ConfirmDialog>
    </>
  );
}
