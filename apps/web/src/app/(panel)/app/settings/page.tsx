'use client';

import { Building2, CreditCard } from 'lucide-react';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import type { TenantProfile } from '@cosmospos/types';
import { tenantSettingsUpdateSchema } from '@cosmospos/validation';
import { useSession } from '../../../../components/session/session-provider';
import { Alert } from '../../../../components/ui/alert';
import { Badge, StatusPill } from '../../../../components/ui/badge';
import { Button } from '../../../../components/ui/button';
import { UsageMeter } from '../../../../components/ui/chart';
import { FormField, Input } from '../../../../components/ui/form';
import { DescriptionList, ErrorState, Skeleton } from '../../../../components/ui/layout';
import { useToast } from '../../../../components/ui/overlay';
import { api } from '../../../../lib/auth-client';
import { formatDate } from '../../../../lib/format';
import {
  applyServerErrors,
  formResolver,
  str,
  useUnsavedChangesWarning,
} from '../../../../lib/forms';
import { errorMessage, useApi } from '../../../../lib/use-api';

interface Values {
  name: string;
  legalName: string;
  contactEmail: string;
  contactPhone: string;
  website: string;
}

export default function BusinessSettingsPage() {
  const { can, reload: reloadSession } = useSession();
  const tenant = useApi<TenantProfile>('/tenant');
  const toast = useToast();
  const manage = can('tenant.settings.manage');
  const form = useForm<Values>({ resolver: formResolver<Values>(tenantSettingsUpdateSchema) });
  const { register, handleSubmit, reset, formState, setError } = form;
  useUnsavedChangesWarning(formState.isDirty);

  useEffect(() => {
    if (tenant.data)
      reset({
        name: tenant.data.name,
        legalName: str(tenant.data.legalName),
        contactEmail: str(tenant.data.contactEmail),
        contactPhone: str(tenant.data.contactPhone),
        website: str(tenant.data.website),
      });
  }, [tenant.data, reset]);

  if (tenant.error) return <ErrorState message={tenant.error.message} onRetry={tenant.reload} />;
  if (!tenant.data)
    return (
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Skeleton className="h-96 rounded-card-lg" />
        <Skeleton className="h-72 rounded-card-lg" />
      </div>
    );
  const t = tenant.data;

  const onSubmit = handleSubmit(async (v) => {
    const blank = (s: string | undefined) => (s && s.trim() ? s.trim() : null);
    try {
      await api('/tenant', {
        method: 'PATCH',
        body: {
          name: v.name.trim(),
          legalName: blank(v.legalName),
          contactEmail: blank(v.contactEmail),
          contactPhone: blank(v.contactPhone),
          website: blank(v.website),
        },
      });
      toast.success('İşletme bilgileri kaydedildi.');
      await Promise.all([tenant.reload(), reloadSession()]);
    } catch (err) {
      if (!applyServerErrors(err, setError)) toast.error(errorMessage(err));
    }
  });

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[1fr_340px]">
      <form
        onSubmit={onSubmit}
        noValidate
        className="rounded-card-lg border border-border bg-surface p-6 shadow-card"
      >
        <header className="mb-5">
          <h2 className="font-semibold">İşletme bilgileri</h2>
          <p className="mt-1 text-xs text-muted">
            Fiş, fatura ve müşteri iletişiminde kullanılan bilgiler.
          </p>
        </header>
        <div className="grid gap-4 xl:grid-cols-2">
          {!manage ? (
            <div className="xl:col-span-2">
              <Alert tone="info">
                Bu bilgileri yalnızca işletme ayarlarını yönetme yetkisi olan kullanıcılar
                değiştirebilir.
              </Alert>
            </div>
          ) : null}
          <fieldset disabled={!manage} className="contents">
            <FormField
              label="İşletme adı"
              required
              error={formState.errors.name?.message}
              className="xl:col-span-2"
            >
              <Input {...register('name')} />
            </FormField>
            <FormField
              label="Ticari unvan"
              optional
              error={formState.errors.legalName?.message}
              className="xl:col-span-2"
              hint="Resmî belgelerde görünen tam unvan."
            >
              <Input {...register('legalName')} />
            </FormField>
            <FormField
              label="İletişim e-postası"
              optional
              error={formState.errors.contactEmail?.message}
            >
              <Input type="email" {...register('contactEmail')} />
            </FormField>
            <FormField
              label="İletişim telefonu"
              optional
              error={formState.errors.contactPhone?.message}
            >
              <Input type="tel" {...register('contactPhone')} />
            </FormField>
            <FormField
              label="Web sitesi"
              optional
              error={formState.errors.website?.message}
              className="xl:col-span-2"
              hint="https:// ile başlamalıdır."
            >
              <Input type="url" placeholder="https://" {...register('website')} />
            </FormField>
          </fieldset>
        </div>
        {manage ? (
          <div className="mt-6 flex justify-end gap-2 border-t border-border pt-5">
            <Button
              variant="secondary"
              type="button"
              disabled={!formState.isDirty}
              onClick={() => reset()}
            >
              Değişiklikleri geri al
            </Button>
            <Button type="submit" loading={formState.isSubmitting} disabled={!formState.isDirty}>
              Kaydet
            </Button>
          </div>
        ) : null}
      </form>

      <aside className="space-y-6">
        <section className="rounded-card-lg border border-border bg-surface p-6 shadow-card">
          <header className="mb-4 flex items-center gap-3">
            <span className="grid size-9 place-items-center rounded-xl bg-primary/10 text-primary">
              <CreditCard className="size-4" aria-hidden />
            </span>
            <div>
              <h2 className="font-semibold">Paket ve kullanım</h2>
              <p className="text-xs text-muted">
                Faturalandırma ekranı abonelik modülüyle gelecek.
              </p>
            </div>
          </header>
          {t.subscription ? (
            <div className="mb-5 flex flex-wrap items-center gap-2">
              <Badge tone="primary">{t.subscription.plan.name}</Badge>
              <StatusPill status={t.subscription.status} />
              {t.subscription.trialEndsAt ? (
                <span className="text-xs text-muted">
                  Deneme bitişi: {formatDate(t.subscription.trialEndsAt)}
                </span>
              ) : null}
            </div>
          ) : (
            <p className="mb-5 text-sm text-muted">Aktif abonelik bulunamadı.</p>
          )}
          <div className="space-y-4">
            <UsageMeter
              label="Şubeler"
              used={t.usage.branches.used}
              limit={t.usage.branches.limit}
            />
            <UsageMeter
              label="Panel kullanıcıları"
              used={t.usage.users.used}
              limit={t.usage.users.limit}
            />
          </div>
        </section>
        <section className="rounded-card-lg border border-border bg-surface p-6 shadow-card">
          <header className="mb-4 flex items-center gap-3">
            <span className="grid size-9 place-items-center rounded-xl bg-info/10 text-info">
              <Building2 className="size-4" aria-hidden />
            </span>
            <h2 className="font-semibold">Hesap</h2>
          </header>
          <DescriptionList
            columns={1}
            items={[
              { term: 'Kısa ad', value: <span className="font-mono text-xs">{t.slug}</span> },
              { term: 'Durum', value: <StatusPill status={t.status} /> },
              { term: 'Kayıt tarihi', value: formatDate(t.createdAt) },
              ...(t.isDemo
                ? [{ term: 'Tür', value: <Badge tone="warning">Demo hesabı</Badge> }]
                : []),
            ]}
          />
        </section>
      </aside>
    </div>
  );
}
