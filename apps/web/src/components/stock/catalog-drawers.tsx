'use client';

import { useEffect, useState } from 'react';
import type {
  AllergenPresence,
  InventoryItemView,
  StockUnit,
  SupplierView,
} from '@cosmospos/types';
import { Button } from '../ui/button';
import { Segmented } from '../ui/data';
import { FormField, Input, Select, Switch, Textarea } from '../ui/form';
import { Drawer, useToast } from '../ui/overlay';
import { api } from '../../lib/auth-client';
import { NUTRITION_FIELDS, type NutritionKey } from '../../lib/menu-labels';
import { inputToMinor, minorToInput } from '../../lib/money';
import { UNIT_LABELS } from '../../lib/stock';
import { errorMessage, fieldErrors, useApi } from '../../lib/use-api';

const emptyNutrition = () =>
  Object.fromEntries(NUTRITION_FIELDS.map(([k]) => [k, ''])) as Record<NutritionKey, string>;
const numOrNull = (v: string) => {
  const t = v.trim().replace(',', '.');
  return t === '' ? null : Number(t);
};
const REF_LABEL: Record<StockUnit, string> = {
  g: '100 g',
  kg: '100 g',
  ml: '100 ml',
  l: '100 ml',
  piece: '1 adet',
};

/** Create / edit a stock card (business-wide). */
export function ItemDrawer({
  open,
  item,
  suppliers,
  onClose,
  onSaved,
}: {
  open: boolean;
  item: InventoryItemView | null;
  suppliers: SupplierView[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [unit, setUnit] = useState<StockUnit>('kg');
  const [cost, setCost] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [nutrition, setNutrition] = useState(emptyNutrition);
  const [allergenMap, setAllergenMap] = useState<Record<string, AllergenPresence>>({});
  const allergenList = useApi<{ code: string; nameTr: string }[]>(open ? '/allergens' : null);

  useEffect(() => {
    if (!open) return;
    setNutrition(
      item?.nutrition
        ? (Object.fromEntries(
            NUTRITION_FIELDS.map(([k]) => [k, item.nutrition![k]?.toString() ?? '']),
          ) as Record<NutritionKey, string>)
        : emptyNutrition(),
    );
    setAllergenMap(Object.fromEntries(item?.allergens.map((a) => [a.code, a.presence]) ?? []));
    setName(item?.name ?? '');
    setSku(item?.sku ?? '');
    setUnit(item?.unit ?? 'kg');
    setCost(item ? minorToInput(item.unitCostMinor) : '');
    setSupplierId(item?.supplier?.id ?? '');
    setActive(item?.isActive ?? true);
    setErrors({});
  }, [open, item]);

  const save = async () => {
    setSaving(true);
    setErrors({});
    try {
      await api(item ? `/inventory-items/${item.id}` : '/inventory-items', {
        method: item ? 'PATCH' : 'POST',
        body: {
          name,
          sku,
          unit,
          unitCostMinor: inputToMinor(cost) ?? 0,
          supplierId: supplierId || null,
          isActive: active,
          nutrition: NUTRITION_FIELDS.some(([k]) => nutrition[k].trim() !== '')
            ? Object.fromEntries(NUTRITION_FIELDS.map(([k]) => [k, numOrNull(nutrition[k])]))
            : null,
          allergens: Object.entries(allergenMap).map(([code, presence]) => ({ code, presence })),
        },
      });
      toast.success(item ? 'Stok kartı güncellendi.' : 'Stok kartı eklendi.');
      onSaved();
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={item ? 'Stok kartını düzenle' : 'Yeni stok kartı'}
      description="Stok kartı tüm şubelerde ortaktır; miktarlar şube bazında tutulur."
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Vazgeç
          </Button>
          <Button loading={saving} onClick={save}>
            Kaydet
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <FormField label="Ad" required error={errors.name}>
          <Input
            value={name}
            maxLength={160}
            onChange={(e) => setName(e.target.value)}
            placeholder="ör. Dana kıyma"
          />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            label="Birim"
            required
            error={errors.unit}
            hint={item ? 'Hareketi olan kartın birimi değişmez.' : undefined}
          >
            <Select value={unit} onChange={(e) => setUnit(e.target.value as StockUnit)}>
              {(Object.keys(UNIT_LABELS) as StockUnit[]).map((u) => (
                <option key={u} value={u}>
                  {UNIT_LABELS[u]}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField
            label={`Birim maliyet (₺ / ${UNIT_LABELS[unit]})`}
            error={errors.unitCostMinor}
          >
            <Input
              inputMode="decimal"
              value={cost}
              onChange={(e) => setCost(e.target.value)}
              placeholder="0"
            />
          </FormField>
          <FormField label="Stok kodu" optional error={errors.sku}>
            <Input value={sku} maxLength={64} onChange={(e) => setSku(e.target.value)} />
          </FormField>
          <FormField label="Tedarikçi" optional error={errors.supplierId}>
            <Select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              <option value="">—</option>
              {suppliers
                .filter((s) => s.isActive || s.id === supplierId)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </Select>
          </FormField>
        </div>
        <Switch
          checked={active}
          onChange={setActive}
          label="Aktif"
          description="Pasif kart stok listesinde görünmez ve tedarik girişi alınmaz; geçmişi korunur."
        />
        <section className="space-y-3 border-t border-border pt-4">
          <div>
            <h3 className="text-sm font-semibold">Besin değerleri ({REF_LABEL[unit]} başına)</h3>
            <p className="text-xs text-muted">
              İsteğe bağlı. Ürün etiketleri reçeteden bu değerlerle hesaplanır. Bilinmeyeni boş
              bırakın; 0 yazmayın.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {NUTRITION_FIELDS.map(([k, label, u]) => (
              <FormField key={k} label={`${label} (${u})`} error={errors[`nutrition.${k}`]}>
                <Input
                  inputMode="decimal"
                  value={nutrition[k]}
                  onChange={(e) => setNutrition({ ...nutrition, [k]: e.target.value })}
                />
              </FormField>
            ))}
          </div>
        </section>
        <section className="space-y-3 border-t border-border pt-4">
          <div>
            <h3 className="text-sm font-semibold">Alerjenler</h3>
            <p className="text-xs text-muted">
              Bu malzemenin içerdiği alerjenler; reçetesinde kullanıldığı ürünlere önerilir.
            </p>
          </div>
          {errors.allergens ? <p className="text-sm text-danger">{errors.allergens}</p> : null}
          {allergenList.data ? (
            <div className="grid gap-2">
              {allergenList.data.map((a) => (
                <div
                  key={a.code}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border px-3 py-2"
                >
                  <span className="text-sm">{a.nameTr}</span>
                  <Segmented
                    label={`${a.nameTr} durumu`}
                    value={allergenMap[a.code] ?? 'none'}
                    onChange={(v) =>
                      setAllergenMap((prev) => {
                        const next = { ...prev };
                        if (v === 'none') delete next[a.code];
                        else next[a.code] = v;
                        return next;
                      })
                    }
                    options={[
                      { value: 'none', label: 'Yok' },
                      { value: 'contains', label: 'İçerir' },
                      { value: 'may_contain', label: 'İçerebilir' },
                    ]}
                  />
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted">Alerjen listesi yükleniyor…</p>
          )}
        </section>
      </div>
    </Drawer>
  );
}

export function SupplierDrawer({
  open,
  supplier,
  onClose,
  onSaved,
}: {
  open: boolean;
  supplier: SupplierView | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [form, setForm] = useState({
    name: '',
    contactName: '',
    phone: '',
    email: '',
    taxNumber: '',
    notes: '',
    isActive: true,
  });
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!open) return;
    setForm({
      name: supplier?.name ?? '',
      contactName: supplier?.contactName ?? '',
      phone: supplier?.phone ?? '',
      email: supplier?.email ?? '',
      taxNumber: supplier?.taxNumber ?? '',
      notes: supplier?.notes ?? '',
      isActive: supplier?.isActive ?? true,
    });
    setErrors({});
  }, [open, supplier]);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = async () => {
    setSaving(true);
    setErrors({});
    try {
      await api(supplier ? `/suppliers/${supplier.id}` : '/suppliers', {
        method: supplier ? 'PATCH' : 'POST',
        body: form,
      });
      toast.success(supplier ? 'Tedarikçi güncellendi.' : 'Tedarikçi eklendi.');
      onSaved();
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={supplier ? 'Tedarikçiyi düzenle' : 'Yeni tedarikçi'}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Vazgeç
          </Button>
          <Button loading={saving} onClick={save}>
            Kaydet
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <FormField label="Firma adı" required error={errors.name}>
          <Input value={form.name} maxLength={160} onChange={set('name')} />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Yetkili" optional error={errors.contactName}>
            <Input value={form.contactName} maxLength={120} onChange={set('contactName')} />
          </FormField>
          <FormField label="Telefon" optional error={errors.phone}>
            <Input type="tel" value={form.phone} onChange={set('phone')} />
          </FormField>
          <FormField label="E-posta" optional error={errors.email}>
            <Input type="email" value={form.email} onChange={set('email')} />
          </FormField>
          <FormField label="Vergi / TC kimlik no" optional error={errors.taxNumber}>
            <Input
              inputMode="numeric"
              maxLength={11}
              value={form.taxNumber}
              onChange={set('taxNumber')}
            />
          </FormField>
        </div>
        <FormField label="Notlar" optional error={errors.notes}>
          <Textarea
            rows={3}
            maxLength={1000}
            value={form.notes}
            onChange={set('notes')}
            placeholder="ör. Salı ve cuma teslimat"
          />
        </FormField>
        <Switch
          checked={form.isActive}
          onChange={(v) => setForm((f) => ({ ...f, isActive: v }))}
          label="Aktif"
        />
      </div>
    </Drawer>
  );
}
