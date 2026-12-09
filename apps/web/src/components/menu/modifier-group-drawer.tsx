'use client';

import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { ModifierGroupView } from '@cosmospos/types';
import { modifierGroupSchema } from '@cosmospos/validation';
import { api } from '../../lib/auth-client';
import { confirmDiscard } from '../../lib/forms';
import { selectionRule } from '../../lib/menu-labels';
import { inputToMinor, minorToInput } from '../../lib/money';
import { errorMessage, fieldErrors } from '../../lib/use-api';
import { Button } from '../ui/button';
import { Segmented } from '../ui/data';
import { FormField, Input, Switch } from '../ui/form';
import { Drawer, IconButton } from '../ui/overlay';

interface OptionRow {
  key: string;
  id?: string;
  name: string;
  price: string;
  isActive: boolean;
}

let seq = 0;
const newKey = () => `n${++seq}`;

export function ModifierGroupDrawer({
  group,
  onClose,
  onSaved,
}: {
  group: ModifierGroupView | null;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const [name, setName] = useState(group?.name ?? '');
  const [kind, setKind] = useState<'add_on' | 'choice'>(group?.kind ?? 'add_on');
  const [required, setRequired] = useState((group?.minSelect ?? 0) > 0);
  const [minSelect, setMinSelect] = useState(String(group?.minSelect ?? 0));
  const [maxSelect, setMaxSelect] = useState(
    group?.maxSelect === null || group?.maxSelect === undefined ? '' : String(group.maxSelect),
  );
  const [isActive, setIsActive] = useState(group?.isActive ?? true);
  const [options, setOptions] = useState<OptionRow[]>(
    group?.modifiers
      .filter((m) => m.isActive)
      .map((m) => ({
        key: m.id,
        id: m.id,
        name: m.name,
        price: minorToInput(m.priceDeltaMinor),
        isActive: m.isActive,
      })) ?? [{ key: newKey(), name: '', price: '', isActive: true }],
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const touch = () => setDirty(true);

  const close = () => {
    if (confirmDiscard(dirty)) onClose();
  };

  const update = (key: string, patch: Partial<OptionRow>) => {
    touch();
    setOptions((prev) => prev.map((o) => (o.key === key ? { ...o, ...patch } : o)));
  };
  const move = (index: number, delta: -1 | 1) => {
    touch();
    setOptions((prev) => {
      const next = [...prev];
      const target = index + delta;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target]!, next[index]!];
      return next;
    });
  };

  function payload() {
    const priceErrors: Record<string, string> = {};
    const modifiers = options.map((o, i) => {
      const price = o.price.trim() === '' ? 0 : inputToMinor(o.price);
      if (price === null) priceErrors[`modifiers.${i}.priceDeltaMinor`] = 'Geçerli bir tutar girin';
      return { id: o.id, name: o.name, priceDeltaMinor: price ?? 0, isActive: o.isActive };
    });
    const min = kind === 'choice' ? (required ? 1 : 0) : Number(minSelect) || 0;
    const max = kind === 'choice' ? 1 : maxSelect.trim() === '' ? null : Number(maxSelect);
    return {
      priceErrors,
      body: { name, kind, minSelect: min, maxSelect: max, isActive, modifiers },
    };
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const { body, priceErrors } = payload();
    const parsed = modifierGroupSchema.safeParse(body);
    const next: Record<string, string> = { ...priceErrors };
    if (!parsed.success) {
      for (const i of parsed.error.issues) next[i.path.join('.')] ??= i.message;
    }
    if (Object.keys(next).length || !parsed.success) {
      setErrors(next);
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      if (group) {
        await api(`/modifier-groups/${group.id}`, { method: 'PUT', body: parsed.data });
        await onSaved('Ekstra grubu güncellendi.');
      } else {
        await api('/modifier-groups', { method: 'POST', body: parsed.data });
        await onSaved('Ekstra grubu eklendi.');
      }
    } catch (err) {
      setErrors(fieldErrors(err));
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const preview = payload().body;

  return (
    <Drawer
      open
      onClose={close}
      title={group ? 'Ekstra grubunu düzenle' : 'Yeni ekstra grubu'}
      description={selectionRule(preview)}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={close} disabled={saving}>
            Vazgeç
          </Button>
          <Button type="submit" form="modifier-form" loading={saving}>
            Kaydet
          </Button>
        </div>
      }
    >
      <form id="modifier-form" onSubmit={submit} className="space-y-5" noValidate>
        {formError ? (
          <p role="alert" className="rounded-lg bg-danger/8 px-3 py-2 text-sm text-danger">
            {formError}
          </p>
        ) : null}
        <FormField label="Grup adı" required error={errors.name}>
          <Input
            value={name}
            onChange={(e) => {
              touch();
              setName(e.target.value);
            }}
            maxLength={120}
            autoFocus
            placeholder="ör. Burger ekstraları"
          />
        </FormField>
        <FormField label="Seçim türü">
          <Segmented
            label="Seçim türü"
            value={kind}
            onChange={(v) => {
              touch();
              setKind(v);
            }}
            options={[
              { value: 'add_on', label: 'Ekstra (çoklu)' },
              { value: 'choice', label: 'Seçim (tekli)' },
            ]}
          />
        </FormField>
        {kind === 'choice' ? (
          <Switch
            checked={required}
            onChange={(v) => {
              touch();
              setRequired(v);
            }}
            label="Seçim zorunlu"
            description="Müşteri sipariş verirken seçeneklerden birini seçmek zorunda olur."
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="En az seçim" error={errors.minSelect}>
              <Input
                type="number"
                min={0}
                inputMode="numeric"
                value={minSelect}
                onChange={(e) => {
                  touch();
                  setMinSelect(e.target.value);
                }}
              />
            </FormField>
            <FormField label="En fazla seçim" hint="Boş: sınırsız" error={errors.maxSelect}>
              <Input
                type="number"
                min={1}
                inputMode="numeric"
                value={maxSelect}
                onChange={(e) => {
                  touch();
                  setMaxSelect(e.target.value);
                }}
              />
            </FormField>
          </div>
        )}

        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium">Seçenekler</legend>
          {errors.modifiers ? <p className="text-xs text-danger">{errors.modifiers}</p> : null}
          {options.map((o, i) => (
            <div key={o.key} className="rounded-xl border border-border p-3">
              <div className="flex items-start gap-2">
                <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[1fr_8rem]">
                  <FormField
                    label={<span className="sr-only">Seçenek {i + 1} adı</span>}
                    error={errors[`modifiers.${i}.name`]}
                  >
                    <Input
                      value={o.name}
                      onChange={(e) => update(o.key, { name: e.target.value })}
                      placeholder="Seçenek adı"
                      maxLength={120}
                    />
                  </FormField>
                  <FormField
                    label={<span className="sr-only">Seçenek {i + 1} ek fiyatı</span>}
                    error={errors[`modifiers.${i}.priceDeltaMinor`]}
                  >
                    <Input
                      value={o.price}
                      onChange={(e) => update(o.key, { price: e.target.value })}
                      placeholder="+0"
                      inputMode="decimal"
                      aria-describedby="price-hint"
                    />
                  </FormField>
                </div>
                <div className="flex shrink-0 items-center">
                  <IconButton
                    label={`Seçenek ${i + 1} yukarı`}
                    onClick={() => move(i, -1)}
                    className={i === 0 ? 'pointer-events-none opacity-30' : ''}
                  >
                    <ArrowUp className="size-4" aria-hidden />
                  </IconButton>
                  <IconButton
                    label={`Seçenek ${i + 1} aşağı`}
                    onClick={() => move(i, 1)}
                    className={i === options.length - 1 ? 'pointer-events-none opacity-30' : ''}
                  >
                    <ArrowDown className="size-4" aria-hidden />
                  </IconButton>
                  <IconButton
                    label={`Seçenek ${i + 1} kaldır`}
                    onClick={() => {
                      touch();
                      setOptions((prev) => prev.filter((x) => x.key !== o.key));
                    }}
                    className={options.length === 1 ? 'pointer-events-none opacity-30' : ''}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </IconButton>
                </div>
              </div>
            </div>
          ))}
          <p id="price-hint" className="text-xs text-muted">
            Ek fiyat ₺ cinsinden (ör. 25 veya 12,50). Boş bırakılırsa ücretsiz.
          </p>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            icon={<Plus className="size-4" aria-hidden />}
            onClick={() => {
              touch();
              setOptions((prev) => [
                ...prev,
                { key: newKey(), name: '', price: '', isActive: true },
              ]);
            }}
          >
            Seçenek ekle
          </Button>
        </fieldset>
        <Switch
          checked={isActive}
          onChange={(v) => {
            touch();
            setIsActive(v);
          }}
          label="Grup aktif"
          description="Pasif grup ürünlerde gösterilmez."
        />
      </form>
    </Drawer>
  );
}
