'use client';

import { Building2, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useState } from 'react';
import type {
  CreateTenantResponse,
  Paginated,
  PlatformPlan,
  PlatformTenantSummary,
} from '@cosmospos/types';
import { useSession } from '../../../../components/session/session-provider';
import { Alert } from '../../../../components/ui/alert';
import { Badge, StatusPill } from '../../../../components/ui/badge';
import { Button } from '../../../../components/ui/button';
import { OneTimeLink } from '../../../../components/ui/copy-field';
import {
  DataTable,
  FilterBar,
  Pagination,
  SearchInput,
  Segmented,
  type Column,
} from '../../../../components/ui/data';
import { FormField, Input, Select } from '../../../../components/ui/form';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingRows,
  PageHeader,
} from '../../../../components/ui/layout';
import { Modal, useToast } from '../../../../components/ui/overlay';
import { api } from '../../../../lib/auth-client';
import { formatDate } from '../../../../lib/format';
import { formatMoney } from '../../../../lib/money';
import { slugify } from '../../../../lib/slug';
import { errorMessage, fieldErrors, qs, useApi } from '../../../../lib/use-api';

type StatusFilter = 'all' | 'trial' | 'active' | 'suspended' | 'inactive';

export default function TenantsPage() {
  const { can } = useSession();
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const allowed = can('platform.tenants.manage');
  const list = useApi<Paginated<PlatformTenantSummary>>(
    allowed
      ? `/platform/tenants${qs({ page, pageSize: 25, search, status: status === 'all' ? undefined : status })}`
      : null,
  );
  const onSearch = useCallback((v: string) => {
    setSearch(v);
    setPage(1);
  }, []);
  if (!allowed) return <ForbiddenState />;

  const columns: Column<PlatformTenantSummary>[] = [
    {
      key: 'name',
      header: 'Restoran',
      cell: (t) => (
        <span className="min-w-0">
          <span className="flex items-center gap-2 font-medium">
            <span className="truncate">{t.name}</span>
            {t.isDemo ? <Badge tone="warning">Demo</Badge> : null}
          </span>
          <span className="block truncate font-mono text-xs text-muted">{t.slug}</span>
        </span>
      ),
    },
    { key: 'status', header: 'Durum', cell: (t) => <StatusPill status={t.status} /> },
    {
      key: 'plan',
      header: 'Paket',
      cell: (t) => t.subscription?.plan.name ?? <span className="text-muted">—</span>,
    },
    {
      key: 'branches',
      header: 'Şube',
      numeric: true,
      cell: (t) => t.branchCount,
      hideOnMobile: true,
    },
    {
      key: 'users',
      header: 'Kullanıcı',
      numeric: true,
      cell: (t) => t.userCount,
      hideOnMobile: true,
    },
    { key: 'created', header: 'Kayıt', cell: (t) => formatDate(t.createdAt), hideOnMobile: true },
  ];

  return (
    <>
      <PageHeader
        title="Restoranlar"
        description="Platformdaki tüm işletmeler, abonelik durumları ve kullanım."
        actions={
          <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setCreating(true)}>
            Restoran oluştur
          </Button>
        }
      />
      <div className="rounded-card-lg border border-border bg-surface shadow-card">
        <FilterBar>
          <SearchInput value={search} onChange={onSearch} label="Restoran ara" />
          <Segmented<StatusFilter>
            label="Durum"
            value={status}
            onChange={(v) => {
              setStatus(v);
              setPage(1);
            }}
            options={[
              { value: 'all', label: 'Tümü' },
              { value: 'trial', label: 'Deneme' },
              { value: 'active', label: 'Aktif' },
              { value: 'suspended', label: 'Askıda' },
              { value: 'inactive', label: 'Pasif' },
            ]}
          />
        </FilterBar>
        {list.error ? (
          <ErrorState message={list.error.message} onRetry={list.reload} />
        ) : !list.data ? (
          <div className="px-6 py-4">
            <LoadingRows />
          </div>
        ) : list.data.items.length === 0 ? (
          <EmptyState
            icon={Building2}
            title="Restoran bulunamadı"
            description={
              search || status !== 'all'
                ? 'Filtreleri değiştirmeyi deneyin.'
                : 'İlk restoranı oluşturun.'
            }
          />
        ) : (
          <>
            <DataTable
              caption="Restoran listesi"
              columns={columns}
              rows={list.data.items}
              rowKey={(t) => t.id}
              onRowClick={(t) => router.push(`/admin/tenants/${t.id}`)}
            />
            <Pagination
              page={list.data.page}
              pageSize={list.data.pageSize}
              total={list.data.total}
              onPage={setPage}
            />
          </>
        )}
      </div>
      {creating ? (
        <CreateTenantModal
          onClose={() => setCreating(false)}
          onCreated={() => void list.reload()}
        />
      ) : null}
    </>
  );
}

function CreateTenantModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const toast = useToast();
  const plans = useApi<PlatformPlan[]>('/platform/plans');
  const [f, setF] = useState({
    name: '',
    slug: '',
    legalName: '',
    planCode: '',
    /** '' = the package's own trial length; '0' = no trial. */
    trialDays: '',
    billingCycle: 'monthly',
    ownerName: '',
    ownerEmail: '',
    branchName: 'Merkez',
    branchSlug: 'merkez',
  });
  const [touched, setTouched] = useState({ slug: false, branchSlug: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<CreateTenantResponse | null>(null);
  const set = (k: keyof typeof f, v: string) =>
    setF((p) => ({
      ...p,
      [k]: v,
      ...(k === 'name' && !touched.slug ? { slug: slugify(v) } : {}),
      ...(k === 'branchName' && !touched.branchSlug ? { branchSlug: slugify(v) } : {}),
    }));
  const planCode = f.planCode || plans.data?.[0]?.code || '';
  const plan = plans.data?.find((p) => p.code === planCode);
  const trialDays = f.trialDays === '' ? (plan?.trialDays ?? 0) : Number(f.trialDays);
  const trialOptions = [...new Set([0, 7, 14, 30, plan?.trialDays ?? 14])].sort((a, b) => a - b);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    setError(null);
    try {
      const res = await api<CreateTenantResponse>('/platform/tenants', {
        method: 'POST',
        body: {
          name: f.name.trim(),
          slug: f.slug,
          legalName: f.legalName.trim() || null,
          planCode,
          trialDays,
          billingCycle: f.billingCycle,
          owner: { email: f.ownerEmail.trim(), fullName: f.ownerName.trim() },
          branch: { name: f.branchName.trim(), slug: f.branchSlug },
        },
      });
      setResult(res);
      toast.success(`${res.tenant.name} oluşturuldu.`);
      onCreated();
    } catch (err) {
      const fe = fieldErrors(err);
      setErrors(fe);
      setError(Object.keys(fe).length ? 'İşaretli alanları kontrol edin.' : errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (result)
    return (
      <Modal
        open
        onClose={onClose}
        title="Restoran oluşturuldu"
        description={`${result.tenant.name} · ${result.owner.email}`}
        footer={<Button onClick={onClose}>Tamam</Button>}
      >
        <OneTimeLink
          title="İşletme sahibinin davet bağlantısı"
          url={result.invitation.url}
          expiresAt={result.invitation.expiresAt}
          emailed={result.invitation.emailed}
        />
      </Modal>
    );

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Yeni restoran"
      description="İşletme, ilk şubesi ve sahibinin hesabı birlikte oluşturulur. Sahip, tek kullanımlık davet bağlantısıyla şifresini belirler."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Vazgeç
          </Button>
          <Button type="submit" form="tenant-form" loading={saving} disabled={!planCode}>
            Oluştur
          </Button>
        </>
      }
    >
      <form id="tenant-form" onSubmit={submit} noValidate className="space-y-6">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="İşletme adı" required error={errors.name}>
            <Input value={f.name} onChange={(e) => set('name', e.target.value)} />
          </FormField>
          <FormField label="Kısa ad" required error={errors.slug}>
            <Input
              className="font-mono"
              value={f.slug}
              onChange={(e) => {
                setTouched((t) => ({ ...t, slug: true }));
                set('slug', slugify(e.target.value));
              }}
            />
          </FormField>
          <FormField label="Ticari unvan" optional error={errors.legalName}>
            <Input value={f.legalName} onChange={(e) => set('legalName', e.target.value)} />
          </FormField>
          <FormField label="Paket" required error={errors.planCode}>
            <Select
              value={planCode}
              onChange={(e) => set('planCode', e.target.value)}
              disabled={!plans.data}
            >
              {(plans.data ?? []).map((p) => (
                <option key={p.code} value={p.code}>
                  {p.name}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Faturalama" required error={errors.billingCycle}>
            <Select value={f.billingCycle} onChange={(e) => set('billingCycle', e.target.value)}>
              <option value="monthly">
                Aylık
                {plan?.priceMonthlyMinor
                  ? ` · ${formatMoney(plan.priceMonthlyMinor, plan.currency)}`
                  : ''}
              </option>
              <option value="yearly">
                Yıllık
                {plan?.priceYearlyMinor
                  ? ` · ${formatMoney(plan.priceYearlyMinor, plan.currency)}`
                  : ''}
              </option>
            </Select>
          </FormField>
          <FormField
            label="Deneme süresi"
            required
            error={errors.trialDays}
            hint={
              trialDays > 0
                ? `${plan?.name ?? 'Paket'} ${trialDays} gün ücretsiz denenir; süre bitince ödeme kaydedilmezse erişim durur.`
                : `${plan?.name ?? 'Paket'} hemen başlar; ilk dönemin ödemesini Abonelikler ekranında faturaya işlersiniz.`
            }
          >
            <Select
              value={String(trialDays)}
              onChange={(e) => set('trialDays', e.target.value)}
              disabled={!plan}
            >
              {trialOptions.map((d) => (
                <option key={d} value={d}>
                  {d === 0 ? 'Deneme yok · paket hemen başlar' : `${d} gün deneme`}
                </option>
              ))}
            </Select>
          </FormField>
        </div>
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-3 text-sm font-semibold">İşletme sahibi</legend>
          <FormField label="Ad soyad" required error={errors['owner.fullName']}>
            <Input
              value={f.ownerName}
              onChange={(e) => set('ownerName', e.target.value)}
              autoComplete="off"
            />
          </FormField>
          <FormField label="E-posta" required error={errors['owner.email']}>
            <Input
              type="email"
              value={f.ownerEmail}
              onChange={(e) => set('ownerEmail', e.target.value)}
              autoComplete="off"
            />
          </FormField>
        </fieldset>
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-3 text-sm font-semibold">İlk şube</legend>
          <FormField label="Şube adı" required error={errors['branch.name']}>
            <Input value={f.branchName} onChange={(e) => set('branchName', e.target.value)} />
          </FormField>
          <FormField label="Şube kısa adı" required error={errors['branch.slug']}>
            <Input
              className="font-mono"
              value={f.branchSlug}
              onChange={(e) => {
                setTouched((t) => ({ ...t, branchSlug: true }));
                set('branchSlug', slugify(e.target.value));
              }}
            />
          </FormField>
        </fieldset>
      </form>
    </Modal>
  );
}
