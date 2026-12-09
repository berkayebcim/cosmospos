'use client';

import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { BranchView, OpeningHours, WeekdayKey } from '@cosmospos/types';
import { Alert } from '../../../../components/ui/alert';
import { Button } from '../../../../components/ui/button';
import { FormField, Input, Select, Switch } from '../../../../components/ui/form';
import { ConfirmDialog, Drawer, IconButton } from '../../../../components/ui/overlay';
import { api } from '../../../../lib/auth-client';
import { confirmDiscard, useUnsavedChangesWarning } from '../../../../lib/forms';
import { slugify } from '../../../../lib/slug';
import { errorMessage, fieldErrors } from '../../../../lib/use-api';

export const WEEKDAY_LABELS: Record<WeekdayKey, string> = {
  mon: 'Pazartesi',
  tue: 'Salı',
  wed: 'Çarşamba',
  thu: 'Perşembe',
  fri: 'Cuma',
  sat: 'Cumartesi',
  sun: 'Pazar',
};

export const WEEKDAY_SHORT: Record<WeekdayKey, string> = {
  mon: 'Pzt',
  tue: 'Sal',
  wed: 'Çar',
  thu: 'Per',
  fri: 'Cum',
  sat: 'Cmt',
  sun: 'Paz',
};

const TIMEZONES = [
  'Europe/Istanbul',
  'Europe/London',
  'Europe/Berlin',
  'Europe/Athens',
  'Asia/Dubai',
  'Asia/Baku',
  'Europe/Moscow',
  'UTC',
];
const CURRENCIES = [
  { code: 'TRY', label: 'Türk lirası (₺)' },
  { code: 'EUR', label: 'Euro (€)' },
  { code: 'USD', label: 'ABD doları ($)' },
  { code: 'GBP', label: 'İngiliz sterlini (£)' },
];

interface FormState {
  name: string;
  slug: string;
  addressLine: string;
  district: string;
  city: string;
  postalCode: string;
  phone: string;
  email: string;
  taxOffice: string;
  taxNumber: string;
  taxRate: string;
  timezone: string;
  currency: string;
  openingHours: OpeningHours;
  requireKitchenAcceptance: boolean;
  stockDeduction: BranchView['stockDeduction'];
  isActive: boolean;
}

function initial(b: BranchView | null): FormState {
  return {
    name: b?.name ?? '',
    slug: b?.slug ?? '',
    addressLine: b?.addressLine ?? '',
    district: b?.district ?? '',
    city: b?.city ?? '',
    postalCode: b?.postalCode ?? '',
    phone: b?.phone ?? '',
    email: b?.email ?? '',
    taxOffice: b?.taxOffice ?? '',
    taxNumber: b?.taxNumber ?? '',
    taxRate: String((b?.defaultTaxRateBps ?? 1000) / 100),
    timezone: b?.timezone ?? 'Europe/Istanbul',
    currency: b?.currency ?? 'TRY',
    openingHours: b?.openingHours ?? {},
    requireKitchenAcceptance: b?.requireKitchenAcceptance ?? true,
    stockDeduction: b?.stockDeduction ?? 'on_accept',
    isActive: b?.isActive ?? true,
  };
}

export function BranchDrawer({
  branch,
  onClose,
  onSaved,
}: {
  branch: BranchView | null;
  onClose: () => void;
  onSaved: (msg: string) => Promise<void>;
}) {
  const [f, setF] = useState<FormState>(() => initial(branch));
  const [dirty, setDirty] = useState(false);
  const [slugTouched, setSlugTouched] = useState(Boolean(branch));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
  useUnsavedChangesWarning(dirty);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setDirty(true);
    setF((prev) => ({
      ...prev,
      [key]: value,
      ...(key === 'name' && !slugTouched ? { slug: slugify(String(value)) } : {}),
    }));
  };
  const text = (key: keyof FormState) => ({
    value: f[key] as string,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => set(key, e.target.value as never),
  });

  const save = async () => {
    setSaving(true);
    setError(null);
    setErrors({});
    const rate = Number(f.taxRate.replace(',', '.'));
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
      setErrors({ defaultTaxRateBps: '0 ile 100 arasında bir oran girin.' });
      setSaving(false);
      return;
    }
    const nul = (v: string) => (v.trim() ? v.trim() : null);
    const body = {
      name: f.name.trim(),
      ...(branch ? {} : { slug: f.slug }),
      addressLine: nul(f.addressLine),
      district: nul(f.district),
      city: nul(f.city),
      postalCode: nul(f.postalCode),
      phone: nul(f.phone),
      email: nul(f.email),
      taxOffice: nul(f.taxOffice),
      taxNumber: nul(f.taxNumber),
      defaultTaxRateBps: Math.round(rate * 100),
      timezone: f.timezone,
      currency: f.currency,
      openingHours: f.openingHours,
      requireKitchenAcceptance: f.requireKitchenAcceptance,
      stockDeduction: f.stockDeduction,
      ...(branch ? { isActive: f.isActive } : {}),
    };
    try {
      if (branch) await api(`/branches/${branch.id}`, { method: 'PATCH', body });
      else await api('/branches', { method: 'POST', body });
      setDirty(false);
      await onSaved(branch ? 'Şube bilgileri kaydedildi.' : 'Şube oluşturuldu.');
    } catch (err) {
      const fe = fieldErrors(err);
      setErrors(fe);
      setError(
        Object.keys(fe).length
          ? 'Bazı alanlar hatalı; işaretli alanları kontrol edin.'
          : errorMessage(err),
      );
    } finally {
      setSaving(false);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (branch?.isActive && !f.isActive) setConfirmDeactivate(true);
    else void save();
  };

  const close = () => confirmDiscard(dirty) && onClose();
  const hoursErrors = Object.entries(errors).filter(
    ([k]) => k === 'openingHours' || k.startsWith('openingHours.'),
  );

  return (
    <Drawer
      open
      onClose={close}
      title={branch ? branch.name : 'Yeni şube'}
      description={
        branch
          ? 'Şube bilgilerini ve operasyon ayarlarını düzenleyin.'
          : 'Şube, paketinizin şube limitine dahildir.'
      }
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Vazgeç
          </Button>
          <Button type="submit" form="branch-form" loading={saving}>
            {branch ? 'Kaydet' : 'Şubeyi oluştur'}
          </Button>
        </>
      }
    >
      <form id="branch-form" onSubmit={submit} className="space-y-8" noValidate>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Şube adı" required error={errors.name} className="sm:col-span-2">
            <Input {...text('name')} required />
          </FormField>
          {!branch ? (
            <FormField
              label="Kısa ad (adres)"
              required
              error={errors.slug}
              hint="QR menü adresinde kullanılır; sonradan değiştirilemez."
              className="sm:col-span-2"
            >
              <Input
                value={f.slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  set('slug', slugify(e.target.value));
                }}
                className="font-mono"
              />
            </FormField>
          ) : null}
        </div>

        <Section title="Adres ve iletişim">
          <FormField label="Adres" optional error={errors.addressLine} className="sm:col-span-2">
            <Input {...text('addressLine')} />
          </FormField>
          <FormField label="İlçe" optional error={errors.district}>
            <Input {...text('district')} />
          </FormField>
          <FormField label="İl" optional error={errors.city}>
            <Input {...text('city')} />
          </FormField>
          <FormField label="Posta kodu" optional error={errors.postalCode}>
            <Input inputMode="numeric" {...text('postalCode')} />
          </FormField>
          <FormField label="Telefon" optional error={errors.phone}>
            <Input type="tel" {...text('phone')} />
          </FormField>
          <FormField label="E-posta" optional error={errors.email} className="sm:col-span-2">
            <Input type="email" {...text('email')} />
          </FormField>
        </Section>

        <Section title="Vergi">
          <FormField label="Vergi dairesi" optional error={errors.taxOffice}>
            <Input {...text('taxOffice')} />
          </FormField>
          <FormField label="Vergi / T.C. kimlik no" optional error={errors.taxNumber}>
            <Input inputMode="numeric" maxLength={11} {...text('taxNumber')} />
          </FormField>
          <FormField
            label="Varsayılan KDV oranı (%)"
            required
            error={errors.defaultTaxRateBps}
            hint="Ürünlerde ayrıca belirtilmezse kullanılır."
          >
            <Input inputMode="decimal" {...text('taxRate')} />
          </FormField>
        </Section>

        <Section title="Bölge">
          <FormField
            label="Saat dilimi"
            required
            error={errors.timezone}
            hint="Vardiya, sipariş ve rapor saatleri bu dilimde gösterilir."
          >
            <Select value={f.timezone} onChange={(e) => set('timezone', e.target.value)}>
              {[...new Set([f.timezone, ...TIMEZONES])].map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Para birimi" required error={errors.currency}>
            <Select value={f.currency} onChange={(e) => set('currency', e.target.value)}>
              {CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </Select>
          </FormField>
        </Section>

        <section className="space-y-3">
          <h3 className="text-sm font-semibold">Çalışma saatleri</h3>
          <p className="text-xs text-muted">
            Kapanış saati açılıştan önceyse gece yarısını geçer (ör. 18:00–02:00).
          </p>
          {hoursErrors.map(([path, msg]) => (
            <p key={path} role="alert" className="text-xs font-medium text-danger">
              {WEEKDAY_LABELS[path.split('.')[1] as WeekdayKey] ?? 'Çalışma saatleri'}: {msg}
            </p>
          ))}
          <OpeningHoursEditor value={f.openingHours} onChange={(v) => set('openingHours', v)} />
        </section>

        <section className="space-y-5 rounded-xl border border-border p-4">
          <h3 className="text-sm font-semibold">Operasyon</h3>
          <Switch
            checked={f.requireKitchenAcceptance}
            onChange={(v) => set('requireKitchenAcceptance', v)}
            label="Siparişler mutfak onayı gerektirsin"
            description="Kapalıysa siparişler doğrudan hazırlanmaya düşer."
          />
          <FormField label="Stok düşüm anı" error={errors.stockDeduction}>
            <Select
              value={f.stockDeduction}
              onChange={(e) => set('stockDeduction', e.target.value as FormState['stockDeduction'])}
            >
              <option value="on_accept">Mutfak siparişi kabul ettiğinde</option>
              <option value="on_ready">Ürün hazır olduğunda</option>
              <option value="on_payment">Ödeme alındığında</option>
            </Select>
          </FormField>
          {branch ? (
            <Switch
              checked={f.isActive}
              onChange={(v) => set('isActive', v)}
              label="Şube aktif"
              description="Pasif şubeler sipariş almaz; geçmiş kayıtlar korunur."
            />
          ) : null}
        </section>
      </form>
      <ConfirmDialog
        open={confirmDeactivate}
        onClose={() => setConfirmDeactivate(false)}
        onConfirm={() => {
          setConfirmDeactivate(false);
          void save();
        }}
        title="Şube pasife alınsın mı?"
        confirmLabel="Pasife al"
        description="Pasif şube yeni sipariş alamaz ve QR menüsü kapanır. Personel, vardiya ve geçmiş kayıtları korunur."
      />
    </Drawer>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold">{title}</h3>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function OpeningHoursEditor({
  value,
  onChange,
}: {
  value: OpeningHours;
  onChange: (v: OpeningHours) => void;
}) {
  const update = (day: WeekdayKey, intervals: { open: string; close: string }[] | null) => {
    const next = { ...value };
    if (intervals && intervals.length) next[day] = intervals;
    else delete next[day];
    onChange(next);
  };
  return (
    <ul className="divide-y divide-border rounded-xl border border-border">
      {(Object.keys(WEEKDAY_LABELS) as WeekdayKey[]).map((day) => {
        const intervals = value[day] ?? [];
        const open = intervals.length > 0;
        return (
          <li key={day} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
            <label className="flex w-32 cursor-pointer items-center gap-2.5 text-sm font-medium">
              <input
                type="checkbox"
                checked={open}
                onChange={(e) =>
                  update(day, e.target.checked ? [{ open: '09:00', close: '23:00' }] : null)
                }
                className="size-[18px] cursor-pointer accent-[var(--orb-primary)]"
              />
              {WEEKDAY_LABELS[day]}
            </label>
            {open ? (
              <div className="flex flex-1 flex-wrap items-center gap-2">
                {intervals.map((iv, i) => (
                  <span key={i} className="flex items-center gap-1.5">
                    <input
                      type="time"
                      aria-label={`${WEEKDAY_LABELS[day]} açılış`}
                      value={iv.open}
                      onChange={(e) =>
                        update(
                          day,
                          intervals.map((x, j) => (j === i ? { ...x, open: e.target.value } : x)),
                        )
                      }
                      className="h-9 rounded-lg border border-border bg-surface px-2 text-sm tabular-nums"
                    />
                    <span className="text-muted">–</span>
                    <input
                      type="time"
                      aria-label={`${WEEKDAY_LABELS[day]} kapanış`}
                      value={iv.close}
                      onChange={(e) =>
                        update(
                          day,
                          intervals.map((x, j) => (j === i ? { ...x, close: e.target.value } : x)),
                        )
                      }
                      className="h-9 rounded-lg border border-border bg-surface px-2 text-sm tabular-nums"
                    />
                    {intervals.length > 1 ? (
                      <IconButton
                        label="Bu aralığı kaldır"
                        className="size-8"
                        onClick={() =>
                          update(
                            day,
                            intervals.filter((_, j) => j !== i),
                          )
                        }
                      >
                        <Trash2 className="size-3.5" aria-hidden />
                      </IconButton>
                    ) : null}
                  </span>
                ))}
                {intervals.length < 3 ? (
                  <IconButton
                    label={`${WEEKDAY_LABELS[day]} için aralık ekle`}
                    className="size-8"
                    onClick={() => update(day, [...intervals, { open: '18:00', close: '23:00' }])}
                  >
                    <Plus className="size-3.5" aria-hidden />
                  </IconButton>
                ) : null}
              </div>
            ) : (
              <span className="text-sm text-muted">Kapalı</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
