'use client';

import { Download, RefreshCw, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { DiningAreaView, TableView } from '@cosmospos/types';
import { FLOOR_COLUMNS, FLOOR_ROWS, tableSchema } from '@cosmospos/validation';
import { api } from '../../lib/auth-client';
import { downloadFile } from '../../lib/download';
import { confirmDiscard } from '../../lib/forms';
import { errorMessage, fieldErrors } from '../../lib/use-api';
import { Alert } from '../ui/alert';
import { Button } from '../ui/button';
import { CopyField } from '../ui/copy-field';
import { Segmented } from '../ui/data';
import { FormField, Input, Select, Switch } from '../ui/form';
import { ConfirmDialog, Drawer, useToast } from '../ui/overlay';

/** First free spot (row by row) for a new table of the given size in an area. */
export function freeSpot(tables: TableView[], areaId: string | null, w = 2, h = 2) {
  const busy = tables.filter((t) => t.areaId === areaId && t.isActive);
  for (let y = 0; y + h <= FLOOR_ROWS; y++) {
    for (let x = 0; x + w <= FLOOR_COLUMNS; x++) {
      const clash = busy.some(
        (t) => x < t.posX + t.width && t.posX < x + w && y < t.posY + t.height && t.posY < y + h,
      );
      if (!clash) return { posX: x, posY: y };
    }
  }
  return { posX: 0, posY: 0 };
}

export function TableDrawer({
  branchId,
  table,
  tables,
  areas,
  defaultAreaId,
  canManage,
  canQr,
  onClose,
  onSaved,
}: {
  branchId: string;
  table: TableView | null;
  tables: TableView[];
  areas: DiningAreaView[];
  defaultAreaId: string | null;
  canManage: boolean;
  canQr: boolean;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const toast = useToast();
  const nextNumber = Math.max(0, ...tables.map((t) => t.number)) + 1;
  const [number, setNumber] = useState(String(table?.number ?? nextNumber));
  const [name, setName] = useState(table?.name ?? '');
  const [capacity, setCapacity] = useState(String(table?.capacity ?? 4));
  const [areaId, setAreaId] = useState(table ? (table.areaId ?? '') : (defaultAreaId ?? ''));
  const [shape, setShape] = useState(table?.shape ?? 'square');
  const [size, setSize] = useState(`${table?.width ?? 2}x${table?.height ?? 2}`);
  const [isActive, setIsActive] = useState(table?.isActive ?? true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'rotate' | 'delete' | 'png' | null>(null);
  const [confirm, setConfirm] = useState<'rotate' | 'delete' | null>(null);
  const [dirty, setDirty] = useState(false);
  const touch =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      setDirty(true);
      set(v);
    };

  const close = () => {
    if (confirmDiscard(dirty)) onClose();
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const [w, h] = size.split('x').map(Number) as [number, number];
    const area = areaId || null;
    const pos =
      table && table.areaId === area && table.width === w && table.height === h
        ? { posX: table.posX, posY: table.posY }
        : freeSpot(
            tables.filter((t) => t.id !== table?.id),
            area,
            w,
            h,
          );
    const parsed = tableSchema.safeParse({
      number: Number(number),
      name,
      capacity: Number(capacity),
      areaId: area,
      shape,
      isActive,
      width: w,
      height: h,
      ...pos,
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const i of parsed.error.issues) next[String(i.path[0])] ??= i.message;
      setErrors(next);
      return;
    }
    setErrors({});
    setBusy('save');
    try {
      if (table) {
        await api(`/branches/${branchId}/tables/${table.id}`, { method: 'PUT', body: parsed.data });
        await onSaved('Masa güncellendi.');
      } else {
        await api(`/branches/${branchId}/tables`, { method: 'POST', body: parsed.data });
        await onSaved(`Masa ${parsed.data.number} eklendi; QR kodu oluşturuldu.`);
      }
    } catch (err) {
      setErrors(fieldErrors(err));
      setFormError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function rotate() {
    if (!table) return;
    setBusy('rotate');
    try {
      await api(`/branches/${branchId}/tables/${table.id}/qr/rotate`, { method: 'POST' });
      setConfirm(null);
      await onSaved('Yeni QR kodu oluşturuldu. Eski kartlar artık çalışmaz.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!table) return;
    setBusy('delete');
    try {
      const res = await api<{ deactivated: boolean }>(`/branches/${branchId}/tables/${table.id}`, {
        method: 'DELETE',
      });
      setConfirm(null);
      await onSaved(
        res.deactivated
          ? `Masa ${table.number} geçmiş siparişleri olduğu için pasife alındı.`
          : `Masa ${table.number} silindi.`,
      );
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function png() {
    if (!table) return;
    setBusy('png');
    try {
      await downloadFile(
        `/branches/${branchId}/tables/${table.id}/qr.png`,
        `masa-${table.number}-qr.png`,
      );
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Drawer
      open
      onClose={close}
      title={table ? `Masa ${table.number}` : 'Yeni masa'}
      description={table?.name ?? 'Masa planına eklenir ve otomatik QR kodu alır.'}
      footer={
        canManage ? (
          <div className="flex items-center justify-between gap-2">
            {table ? (
              <Button
                variant="ghost"
                icon={<Trash2 className="size-4" aria-hidden />}
                onClick={() => setConfirm('delete')}
              >
                Sil
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button variant="secondary" onClick={close} disabled={busy !== null}>
                Vazgeç
              </Button>
              <Button type="submit" form="table-form" loading={busy === 'save'}>
                Kaydet
              </Button>
            </div>
          </div>
        ) : undefined
      }
    >
      <form id="table-form" onSubmit={submit} className="space-y-5" noValidate>
        <fieldset disabled={!canManage} className="contents">
          {formError ? <Alert tone="danger">{formError}</Alert> : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Masa numarası" required error={errors.number}>
              <Input
                inputMode="numeric"
                value={number}
                onChange={(e) => touch(setNumber)(e.target.value)}
              />
            </FormField>
            <FormField label="Kişi sayısı" required error={errors.capacity}>
              <Input
                inputMode="numeric"
                value={capacity}
                onChange={(e) => touch(setCapacity)(e.target.value)}
              />
            </FormField>
          </div>
          <FormField
            label="Masa adı"
            optional
            hint="ör. Pencere kenarı, Teras 3"
            error={errors.name}
          >
            <Input value={name} maxLength={80} onChange={(e) => touch(setName)(e.target.value)} />
          </FormField>
          <FormField label="Bölüm" optional error={errors.areaId}>
            <Select value={areaId} onChange={(e) => touch(setAreaId)(e.target.value)}>
              <option value="">Bölümsüz</option>
              {areas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Şekil">
            <Segmented
              label="Masa şekli"
              value={shape}
              onChange={touch(setShape)}
              options={[
                { value: 'square', label: 'Kare' },
                { value: 'round', label: 'Yuvarlak' },
                { value: 'rectangle', label: 'Dikdörtgen' },
              ]}
            />
          </FormField>
          <FormField label="Plandaki boyut" error={errors.posX}>
            <Segmented
              label="Plandaki boyut"
              value={size}
              onChange={touch(setSize)}
              options={[
                { value: '2x2', label: 'Küçük' },
                { value: '3x2', label: 'Geniş' },
                { value: '3x3', label: 'Büyük' },
                { value: '4x2', label: 'Uzun' },
              ]}
            />
          </FormField>
          <Switch
            checked={isActive}
            onChange={touch(setIsActive)}
            label="Masa kullanımda"
            description="Pasif masanın QR kodu menüyü açmaz."
          />
        </fieldset>
      </form>

      {table && canQr ? (
        <section className="mt-6 space-y-3 border-t border-border pt-5">
          <h3 className="font-semibold">QR kodu</h3>
          {table.qr ? (
            <>
              <CopyField label="Menü bağlantısı" value={table.qr.url} />
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Download className="size-4" aria-hidden />}
                  loading={busy === 'png'}
                  onClick={() => void png()}
                >
                  PNG indir
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<RefreshCw className="size-4" aria-hidden />}
                  onClick={() => setConfirm('rotate')}
                  disabled={!table.isActive}
                >
                  QR'ı yenile
                </Button>
              </div>
            </>
          ) : (
            <p className="text-sm text-muted">Bu masanın aktif QR kodu yok.</p>
          )}
        </section>
      ) : null}

      <ConfirmDialog
        open={confirm === 'rotate'}
        onClose={() => setConfirm(null)}
        onConfirm={() => void rotate()}
        title="QR kodu yenilensin mi?"
        description="Masadaki basılı QR kartı çalışmayı durdurur; yeni kartı yazdırıp masaya koymanız gerekir. Kopyalanan veya fotoğrafı çekilen eski kodların kötüye kullanılmasını önlemek için kullanılır."
        confirmLabel="Yenile"
        loading={busy === 'rotate'}
      />
      <ConfirmDialog
        open={confirm === 'delete'}
        onClose={() => setConfirm(null)}
        onConfirm={() => void remove()}
        title="Masa silinsin mi?"
        description="Geçmiş siparişi olan masalar silinmez, pasife alınır ve QR kodu devre dışı kalır."
        confirmLabel="Sil"
        tone="danger"
        loading={busy === 'delete'}
      />
    </Drawer>
  );
}
