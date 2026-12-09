'use client';

import { Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import type { KitchenStationView } from '@cosmospos/types';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { FormField, Input, Select, Switch } from '../ui/form';
import { Drawer, useToast } from '../ui/overlay';
import { api } from '../../lib/auth-client';
import { STATION_LABELS } from '../../lib/menu-labels';
import { errorMessage, fieldErrors } from '../../lib/use-api';

type Draft = Omit<KitchenStationView, 'id' | 'sortOrder'> & { id: string | null };

const EMPTY: Draft = {
  id: null,
  name: '',
  type: 'hot',
  warnAfterMinutes: 15,
  soundEnabled: true,
  isActive: true,
};

/** Station list and editor for managers (branch.manage). */
export function StationsDrawer({
  open,
  onClose,
  branchId,
  stations,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  branchId: string;
  stations: KitchenStationView[];
  onSaved: () => void;
}) {
  const toast = useToast();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    setErrors({});
    const { id, ...body } = draft;
    try {
      await api(id ? `/branches/${branchId}/stations/${id}` : `/branches/${branchId}/stations`, {
        method: id ? 'PATCH' : 'POST',
        body,
      });
      toast.success(id ? 'İstasyon güncellendi.' : 'İstasyon eklendi.');
      setDraft(null);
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
      onClose={() => {
        setDraft(null);
        onClose();
      }}
      title={draft ? (draft.id ? 'İstasyonu düzenle' : 'Yeni istasyon') : 'İstasyonlar'}
      description={
        draft
          ? 'Ürünler, ürün formundaki istasyon türüne göre bu istasyona düşer.'
          : 'Her ürün türü, aynı türdeki ilk aktif istasyona gider; türü karşılanmayanlar ilk aktif istasyona.'
      }
      footer={
        draft ? (
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDraft(null)} disabled={saving}>
              Vazgeç
            </Button>
            <Button onClick={save} loading={saving}>
              Kaydet
            </Button>
          </div>
        ) : (
          <Button
            onClick={() => setDraft({ ...EMPTY })}
            icon={<Plus className="size-4" aria-hidden />}
          >
            İstasyon ekle
          </Button>
        )
      }
    >
      {draft ? (
        <div className="space-y-5">
          <FormField label="Ad" required error={errors.name}>
            <Input
              value={draft.name}
              maxLength={80}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </FormField>
          <FormField label="Tür" required error={errors.type}>
            <Select
              value={draft.type}
              onChange={(e) => setDraft({ ...draft, type: e.target.value as Draft['type'] })}
            >
              {Object.entries(STATION_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField
            label="Gecikme uyarısı (dakika)"
            hint="Fiş bu süreyi aşınca sarı, iki katını aşınca kırmızı görünür."
            error={errors.warnAfterMinutes}
          >
            <Input
              type="number"
              inputMode="numeric"
              min={1}
              max={240}
              value={draft.warnAfterMinutes}
              onChange={(e) =>
                setDraft({ ...draft, warnAfterMinutes: Number(e.target.value) || 1 })
              }
            />
          </FormField>
          <Switch
            checked={draft.soundEnabled}
            onChange={(v) => setDraft({ ...draft, soundEnabled: v })}
            label="Yeni fişte sesli uyarı"
            description="Ekranda ses açıksa yeni fiş geldiğinde çalar."
          />
          <Switch
            checked={draft.isActive}
            onChange={(v) => setDraft({ ...draft, isActive: v })}
            label="Aktif"
            description="Pasif istasyona yeni fiş düşmez. Şubede en az bir aktif istasyon kalır."
          />
        </div>
      ) : (
        <ul className="divide-y divide-border rounded-card border border-border">
          {stations.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 font-medium">
                  {s.name}
                  {!s.isActive ? <Badge tone="neutral">Pasif</Badge> : null}
                </div>
                <div className="text-xs text-muted">
                  {STATION_LABELS[s.type]} · uyarı {s.warnAfterMinutes} dk · ses{' '}
                  {s.soundEnabled ? 'açık' : 'kapalı'}
                </div>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setErrors({});
                  setDraft({ ...s });
                }}
                icon={<Pencil className="size-4" aria-hidden />}
                aria-label={`${s.name} düzenle`}
              >
                Düzenle
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Drawer>
  );
}
