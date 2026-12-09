'use client';

import { useEffect, useRef, useState } from 'react';
import type { BranchStockRow } from '@cosmospos/types';
import { useBranches } from '../shell/branch-context';
import { Button } from '../ui/button';
import { FormField, Input, Select, Textarea } from '../ui/form';
import { Modal, useToast } from '../ui/overlay';
import { api } from '../../lib/auth-client';
import { formatMoney, inputToMinor, minorToInput } from '../../lib/money';
import { formatQty, parseQty, UNIT_SHORT } from '../../lib/stock';
import { errorMessage, fieldErrors } from '../../lib/use-api';

export type MovementKind = 'purchase_in' | 'waste' | 'count' | 'manual_adjustment' | 'transfer';

const TITLES: Record<MovementKind, string> = {
  purchase_in: 'Tedarik girişi',
  waste: 'Fire / zayi',
  count: 'Sayım',
  manual_adjustment: 'Düzeltme',
  transfer: 'Şubeye transfer',
};

export function MovementDialog({
  branchId,
  row,
  kind,
  onClose,
  onSaved,
}: {
  branchId: string;
  row: BranchStockRow | null;
  kind: MovementKind | null;
  onClose: () => void;
  onSaved: (row: BranchStockRow) => void;
}) {
  const toast = useToast();
  const { branches } = useBranches();
  const others = branches.filter((b) => b.id !== branchId);
  const [quantity, setQuantity] = useState('');
  const [cost, setCost] = useState('');
  const [note, setNote] = useState('');
  const [toBranch, setToBranch] = useState('');
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const key = useRef<string | null>(null);

  useEffect(() => {
    setQuantity(kind === 'count' && row ? String(row.quantity).replace('.', ',') : '');
    setCost(row ? minorToInput(row.unitCostMinor) : '');
    setNote('');
    setToBranch(others[0]?.id ?? '');
    setErrors({});
    key.current = null;
  }, [kind, row?.inventoryItemId]);
  useEffect(() => {
    key.current = null;
  }, [quantity, cost, note, toBranch]);

  if (!row || !kind) return null;
  const unit = UNIT_SHORT[row.unit];
  const q = parseQty(quantity, kind === 'manual_adjustment');
  const preview =
    q === null
      ? null
      : kind === 'purchase_in'
        ? row.quantity + q
        : kind === 'waste' || kind === 'transfer'
          ? row.quantity - q
          : kind === 'count'
            ? q
            : row.quantity + q;

  const save = async () => {
    setErrors({});
    if (q === null || (kind !== 'count' && q === 0)) {
      setErrors({ quantity: 'Geçerli bir miktar girin (en fazla 3 ondalık).' });
      return;
    }
    key.current ??= crypto.randomUUID();
    const base = { idempotencyKey: key.current, inventoryItemId: row.inventoryItemId };
    const body =
      kind === 'purchase_in'
        ? {
            ...base,
            type: kind,
            quantity: q,
            unitCostMinor: inputToMinor(cost),
            note: note.trim() || null,
          }
        : kind === 'count'
          ? { ...base, type: kind, countedQuantity: q, note: note.trim() || null }
          : kind === 'transfer'
            ? { ...base, toBranchId: toBranch, quantity: q, note: note.trim() || null }
            : { ...base, type: kind, quantity: q, note: note.trim() };
    setSaving(true);
    try {
      const next = await api<BranchStockRow>(
        `/branches/${branchId}/stock/${kind === 'transfer' ? 'transfers' : 'movements'}`,
        { method: 'POST', body },
      );
      toast.success(`${TITLES[kind]} kaydedildi.`);
      onSaved(next);
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`${TITLES[kind]} · ${row.name}`}
      description={`Şubedeki miktar: ${formatQty(row.quantity, row.unit)}`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Vazgeç
          </Button>
          <Button loading={saving} onClick={save} disabled={kind === 'transfer' && !toBranch}>
            Kaydet
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {kind === 'transfer' ? (
          others.length === 0 ? (
            <p className="text-sm text-muted">Transfer için başka bir şubeniz yok.</p>
          ) : (
            <FormField label="Hedef şube" required>
              <Select value={toBranch} onChange={(e) => setToBranch(e.target.value)}>
                {others.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </FormField>
          )
        ) : null}
        <FormField
          label={
            kind === 'count'
              ? `Sayılan miktar (${unit})`
              : kind === 'manual_adjustment'
                ? `Değişim (${unit}, eksiltmek için −)`
                : `Miktar (${unit})`
          }
          required
          error={errors.quantity ?? errors.countedQuantity}
          hint={
            preview !== null
              ? `Kayıttan sonra: ${formatQty(Math.round(preview * 1000) / 1000, row.unit)}`
              : undefined
          }
        >
          <Input
            inputMode="decimal"
            autoFocus
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
          />
        </FormField>
        {kind === 'purchase_in' ? (
          <FormField
            label={`Birim maliyet (₺ / ${unit})`}
            optional
            error={errors.unitCostMinor}
            hint={
              q && inputToMinor(cost)
                ? `Toplam: ${formatMoney(Math.round(q * (inputToMinor(cost) ?? 0)))} · kartın maliyeti güncellenir`
                : 'Boş bırakılırsa kartın mevcut maliyeti kullanılır.'
            }
          >
            <Input inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} />
          </FormField>
        ) : null}
        <FormField
          label={kind === 'waste' || kind === 'manual_adjustment' ? 'Gerekçe' : 'Not'}
          required={kind === 'waste' || kind === 'manual_adjustment'}
          optional={!(kind === 'waste' || kind === 'manual_adjustment')}
          error={errors.note}
        >
          <Textarea
            rows={2}
            maxLength={280}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              kind === 'purchase_in'
                ? 'ör. İrsaliye no 4521'
                : kind === 'waste'
                  ? 'ör. Son kullanma tarihi geçti'
                  : undefined
            }
          />
        </FormField>
      </div>
    </Modal>
  );
}
