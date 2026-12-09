'use client';

import { useEffect, useState } from 'react';
import type { PlanView } from '@cosmospos/types';
import { useSession } from '../../../../components/session/session-provider';
import { Alert } from '../../../../components/ui/alert';
import { Badge } from '../../../../components/ui/badge';
import { Button } from '../../../../components/ui/button';
import { FormField, Input, Switch, Textarea } from '../../../../components/ui/form';
import {
  ErrorState,
  ForbiddenState,
  LoadingRows,
  PageHeader,
} from '../../../../components/ui/layout';
import { useToast } from '../../../../components/ui/overlay';
import { api } from '../../../../lib/auth-client';
import { LIMIT_LABELS, MODULE_LABELS } from '../../../../lib/billing';
import { inputToMinor, minorToInput } from '../../../../lib/money';
import { errorMessage, fieldErrors, useApi } from '../../../../lib/use-api';

interface Draft {
  description: string;
  monthly: string;
  yearly: string;
  trialDays: string;
  isPublic: boolean;
  features: Record<string, { enabled: boolean; limit: string }>;
}

function toDraft(p: PlanView): Draft {
  const features: Draft['features'] = {};
  for (const k of [...Object.keys(LIMIT_LABELS), ...Object.keys(MODULE_LABELS)]) {
    const f = p.features.find((x) => x.key === k);
    features[k] = {
      enabled: !!f?.enabled,
      limit: f?.limitValue === null || f?.limitValue === undefined ? '' : String(f.limitValue),
    };
  }
  return {
    description: p.description ?? '',
    monthly: minorToInput(p.priceMonthlyMinor),
    yearly: minorToInput(p.priceYearlyMinor),
    trialDays: String(p.trialDays),
    isPublic: p.isPublic,
    features,
  };
}

function PlanEditor({ plan, onSaved }: { plan: PlanView; onSaved: (p: PlanView) => void }) {
  const toast = useToast();
  const [draft, setDraft] = useState(() => toDraft(plan));
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => setDraft(toDraft(plan)), [plan]);

  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      const next = await api<PlanView>(`/platform/plans/${plan.id}`, {
        method: 'PATCH',
        body: {
          description: draft.description || null,
          priceMonthlyMinor: inputToMinor(draft.monthly) ?? -1,
          priceYearlyMinor: inputToMinor(draft.yearly) ?? -1,
          trialDays: Number(draft.trialDays),
          isPublic: draft.isPublic,
          features: Object.entries(draft.features).map(([key, f]) => ({
            key,
            enabled: f.enabled,
            // Limits: empty = unlimited.
            limitValue: key.startsWith('limit.') && f.limit.trim() !== '' ? Number(f.limit) : null,
          })),
        },
      });
      onSaved(next);
      toast.success(`${plan.name} kaydedildi.`);
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const setF = (k: string, v: Partial<{ enabled: boolean; limit: string }>) =>
    setDraft((d) => ({ ...d, features: { ...d.features, [k]: { ...d.features[k]!, ...v } } }));

  return (
    <section className="rounded-card-lg border border-border bg-surface p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{plan.name}</h2>
        <div className="flex items-center gap-2">
          {plan.isPublic ? <Badge tone="success">Satışta</Badge> : <Badge>Gizli</Badge>}
          <Badge tone="info">{plan.subscriptionCount ?? 0} abonelik</Badge>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <FormField label="Aylık fiyat, vergi hariç (₺)" error={errors.priceMonthlyMinor}>
          <Input
            inputMode="decimal"
            value={draft.monthly}
            onChange={(e) => setDraft((d) => ({ ...d, monthly: e.target.value }))}
          />
        </FormField>
        <FormField label="Yıllık fiyat, vergi hariç (₺)" error={errors.priceYearlyMinor}>
          <Input
            inputMode="decimal"
            value={draft.yearly}
            onChange={(e) => setDraft((d) => ({ ...d, yearly: e.target.value }))}
          />
        </FormField>
        <FormField label="Deneme süresi (gün)" error={errors.trialDays}>
          <Input
            type="number"
            min={0}
            max={365}
            value={draft.trialDays}
            onChange={(e) => setDraft((d) => ({ ...d, trialDays: e.target.value }))}
          />
        </FormField>
        <div className="sm:col-span-3">
          <FormField label="Açıklama" error={errors.description}>
            <Textarea
              rows={2}
              maxLength={500}
              value={draft.description}
              onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
            />
          </FormField>
        </div>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        {Object.entries(LIMIT_LABELS).map(([k, label]) => (
          <FormField key={k} label={`${label} limiti`} hint="Boş = sınırsız">
            <Input
              type="number"
              min={0}
              value={draft.features[k]?.limit ?? ''}
              onChange={(e) => setF(k, { limit: e.target.value, enabled: true })}
            />
          </FormField>
        ))}
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {Object.entries(MODULE_LABELS).map(([k, label]) => (
          <Switch
            key={k}
            checked={draft.features[k]?.enabled ?? false}
            onChange={(v) => setF(k, { enabled: v })}
            label={label}
          />
        ))}
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
        <Switch
          checked={draft.isPublic}
          onChange={(v) => setDraft((d) => ({ ...d, isPublic: v }))}
          label="Restoranlar bu paketi seçebilir"
        />
        <Button loading={busy} onClick={save}>
          Kaydet
        </Button>
      </div>
    </section>
  );
}

export default function PlatformPlansPage() {
  const { can } = useSession();
  const plans = useApi<PlanView[]>(can('platform.plans.manage') ? '/platform/plans/full' : null);
  if (!can('platform.plans.manage')) return <ForbiddenState />;
  return (
    <>
      <PageHeader
        title="Paketler"
        description="Fiyatlar, deneme süresi, limitler ve modüller. Değişiklik bu paketteki tüm restoranlara hemen yansır."
      />
      <div className="mb-6">
        <Alert tone="warning" title="Fiyatlar henüz belirlenmedi">
          Başlangıç fiyatları 0 olarak gelir. Yayından önce gerçek fiyatları buradan girin; vergi
          oranını fatura oluştururken mali müşavirinizle doğrulayın.
        </Alert>
      </div>
      {plans.error ? (
        <ErrorState message={plans.error.message} onRetry={plans.reload} />
      ) : !plans.data ? (
        <LoadingRows rows={8} />
      ) : (
        <div className="space-y-6">
          {plans.data.map((p) => (
            <PlanEditor
              key={p.id}
              plan={p}
              onSaved={(next) =>
                plans.setData((list) => list?.map((x) => (x.id === next.id ? next : x)))
              }
            />
          ))}
        </div>
      )}
    </>
  );
}
