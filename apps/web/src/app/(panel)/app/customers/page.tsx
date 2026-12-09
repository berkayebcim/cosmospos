'use client';

import { Mail, Phone, Plus, UserRound } from 'lucide-react';
import { useCallback, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { CustomerDetailView, CustomerView, Paginated } from '@cosmospos/types';
import { customerCreateSchema } from '@cosmospos/validation';
import { useSession } from '../../../../components/session/session-provider';
import { Alert } from '../../../../components/ui/alert';
import { Badge } from '../../../../components/ui/badge';
import { Button } from '../../../../components/ui/button';
import {
  DataTable,
  FilterBar,
  Pagination,
  SearchInput,
  type Column,
} from '../../../../components/ui/data';
import { Checkbox, FormField, Input, Textarea } from '../../../../components/ui/form';
import {
  Avatar,
  DescriptionList,
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingRows,
  PageHeader,
} from '../../../../components/ui/layout';
import { ConfirmDialog, Drawer, useToast } from '../../../../components/ui/overlay';
import { api } from '../../../../lib/auth-client';
import { formatDate, formatDateTimeShort } from '../../../../lib/format';
import {
  applyServerErrors,
  confirmDiscard,
  formResolver,
  str,
  useUnsavedChangesWarning,
} from '../../../../lib/forms';
import { formatMoney } from '../../../../lib/money';
import { errorMessage, qs, useApi } from '../../../../lib/use-api';

export default function CustomersPage() {
  const { can } = useSession();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<CustomerView | 'new' | null>(null);
  const list = useApi<Paginated<CustomerView>>(
    can('customer.view') ? `/customers${qs({ page, pageSize: 25, search })}` : null,
  );
  const onSearch = useCallback((v: string) => {
    setSearch(v);
    setPage(1);
  }, []);
  if (!can('customer.view')) return <ForbiddenState />;
  const manage = can('customer.manage');

  const columns: Column<CustomerView>[] = [
    {
      key: 'name',
      header: 'Müşteri',
      cell: (c) => (
        <span className="flex items-center gap-3">
          <Avatar name={c.fullName ?? c.email ?? c.phone ?? '?'} />
          <span className="min-w-0">
            <span className="block truncate font-medium">{c.fullName ?? 'İsimsiz müşteri'}</span>
            <span className="block truncate text-xs text-muted">
              {formatDate(c.createdAt)} tarihinde eklendi
            </span>
          </span>
        </span>
      ),
    },
    {
      key: 'phone',
      header: 'Telefon',
      cell: (c) => c.phone ?? <span className="text-muted">—</span>,
    },
    {
      key: 'email',
      header: 'E-posta',
      cell: (c) => c.email ?? <span className="text-muted">—</span>,
      hideOnMobile: true,
    },
    {
      key: 'consent',
      header: 'İzinler',
      cell: (c) => (
        <span className="flex flex-wrap gap-1">
          {c.kvkkNoticeAcceptedAt ? (
            <Badge tone="success">Aydınlatma</Badge>
          ) : (
            <Badge>Aydınlatma yok</Badge>
          )}
          {c.marketingConsentAt ? <Badge tone="info">Pazarlama izni</Badge> : null}
        </span>
      ),
    },
    {
      key: 'orders',
      header: 'Sipariş',
      numeric: true,
      cell: (c) => c.orderCount,
      hideOnMobile: true,
    },
  ];

  return (
    <>
      <PageHeader
        title="Müşteriler"
        description="Müşteri kartları, iletişim bilgileri ve KVKK izinleri ve ziyaret geçmişi. Kasada adisyona bağlanan müşterinin siparişleri kartına işlenir."
        actions={
          manage ? (
            <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setOpen('new')}>
              Müşteri ekle
            </Button>
          ) : null
        }
      />
      <div className="rounded-card-lg border border-border bg-surface shadow-card">
        <FilterBar>
          <SearchInput
            value={search}
            onChange={onSearch}
            placeholder="Ad, telefon veya e-posta"
            label="Müşteri ara"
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
            icon={UserRound}
            title={search ? 'Eşleşen müşteri yok' : 'Henüz müşteri kartı yok'}
            description={
              search
                ? 'Farklı bir ad, telefon veya e-posta deneyin.'
                : 'Düzenli müşterilerinizi kaydederek notlarını ve izinlerini tek yerde tutun.'
            }
            action={
              manage && !search ? (
                <Button
                  icon={<Plus className="size-4" aria-hidden />}
                  onClick={() => setOpen('new')}
                >
                  İlk müşteriyi ekle
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <DataTable
              caption="Müşteri listesi"
              columns={columns}
              rows={list.data.items}
              rowKey={(c) => c.id}
              onRowClick={(c) => setOpen(c)}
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
      {open ? (
        <CustomerDrawer
          customer={open === 'new' ? null : open}
          canManage={manage}
          onClose={() => setOpen(null)}
          onSaved={async (msg) => {
            setOpen(null);
            toast.success(msg);
            await list.reload();
          }}
        />
      ) : null}
    </>
  );
}

interface Values {
  fullName: string;
  phone: string;
  email: string;
  notes: string;
  kvkkNoticeAccepted: boolean;
  marketingConsent: boolean;
}

function CustomerDrawer({
  customer,
  canManage,
  onClose,
  onSaved,
}: {
  customer: CustomerView | null;
  canManage: boolean;
  onClose: () => void;
  onSaved: (msg: string) => Promise<void>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [erase, setErase] = useState(false);
  const [erasing, setErasing] = useState(false);
  const detail = useApi<CustomerDetailView>(customer ? `/customers/${customer.id}` : null);
  const stats = detail.data?.stats;
  const {
    register,
    handleSubmit,
    setError: setFieldError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<Values>({
    resolver: formResolver(customerCreateSchema),
    defaultValues: {
      fullName: str(customer?.fullName),
      phone: str(customer?.phone),
      email: str(customer?.email),
      notes: str(customer?.notes),
      kvkkNoticeAccepted: Boolean(customer?.kvkkNoticeAcceptedAt),
      marketingConsent: Boolean(customer?.marketingConsentAt),
    },
  });
  useUnsavedChangesWarning(isDirty);
  const close = () => confirmDiscard(isDirty) && onClose();

  const submit = handleSubmit(async (v) => {
    setError(null);
    const body = {
      fullName: v.fullName || null,
      phone: v.phone || null,
      email: v.email || null,
      notes: v.notes || null,
      kvkkNoticeAccepted: v.kvkkNoticeAccepted,
      marketingConsent: v.marketingConsent,
    };
    try {
      if (customer) await api(`/customers/${customer.id}`, { method: 'PATCH', body });
      else await api('/customers', { method: 'POST', body });
      await onSaved(customer ? 'Müşteri kartı güncellendi.' : 'Müşteri kartı oluşturuldu.');
    } catch (err) {
      if (!applyServerErrors(err, setFieldError)) setError(errorMessage(err));
    }
  });

  const anonymize = async () => {
    setErasing(true);
    try {
      await api(`/customers/${customer!.id}`, { method: 'DELETE' });
      setErase(false);
      await onSaved('Müşterinin kişisel verileri silindi.');
    } catch (err) {
      setError(errorMessage(err));
      setErasing(false);
      setErase(false);
    }
  };

  return (
    <Drawer
      open
      onClose={close}
      title={customer ? (customer.fullName ?? 'İsimsiz müşteri') : 'Yeni müşteri'}
      description={
        customer
          ? `Kayıt: ${formatDate(customer.createdAt)}`
          : 'Yalnızca gerekli bilgileri kaydedin.'
      }
      footer={
        canManage ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            {customer ? (
              <Button variant="danger" onClick={() => setErase(true)}>
                Kişisel verileri sil
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button variant="secondary" onClick={close}>
                Vazgeç
              </Button>
              <Button type="submit" form="customer-form" loading={isSubmitting}>
                {customer ? 'Kaydet' : 'Müşteriyi ekle'}
              </Button>
            </div>
          </div>
        ) : undefined
      }
    >
      <form id="customer-form" onSubmit={submit} className="space-y-5" noValidate>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {detail.error ? <Alert tone="warning">{detail.error.message}</Alert> : null}
        {stats ? (
          <section aria-label="Ziyaret özeti" className="rounded-xl border border-border p-4">
            {stats.visits === 0 ? (
              <p className="text-sm text-muted">
                Henüz bağlı sipariş yok. Kasada adisyona “Müşteri bağla” ile eklenir.
              </p>
            ) : (
              <DescriptionList
                items={[
                  { term: 'Ziyaret', value: stats.visits },
                  { term: 'Toplam sipariş', value: formatMoney(stats.spentMinor) },
                  { term: 'Ziyaret başına', value: formatMoney(stats.averageMinor) },
                  {
                    term: 'Son ziyaret',
                    value: stats.lastVisitAt ? formatDateTimeShort(stats.lastVisitAt) : '—',
                  },
                  {
                    term: 'En çok aldıkları',
                    value: stats.topProducts.map((p) => `${p.name} (${p.quantity})`).join(', '),
                  },
                ]}
              />
            )}
          </section>
        ) : null}
        <fieldset disabled={!canManage} className="space-y-4">
          <FormField
            label="Ad soyad"
            error={errors.fullName?.message}
            hint="Ad, telefon veya e-postadan en az biri gerekli."
          >
            <Input autoComplete="off" {...register('fullName')} />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Telefon" optional error={errors.phone?.message}>
              <Input type="tel" inputMode="tel" {...register('phone')} />
            </FormField>
            <FormField label="E-posta" optional error={errors.email?.message}>
              <Input type="email" {...register('email')} />
            </FormField>
          </div>
          <FormField
            label="Not"
            optional
            hint="Alerji, tercih gibi servis notları. Hassas sağlık bilgisi yazmayın."
            error={errors.notes?.message}
          >
            <Textarea rows={3} {...register('notes')} />
          </FormField>
          <div className="space-y-3 rounded-xl border border-border p-4">
            <Checkbox
              label="KVKK aydınlatma metni müşteriye sunuldu"
              description="Müşteri, verilerinin hangi amaçla işlendiği konusunda bilgilendirildi."
              {...register('kvkkNoticeAccepted')}
            />
            <Checkbox
              label="Pazarlama iletişimine açık rıza verdi"
              description="Kampanya ve duyuru gönderimi için ayrı ve açık onay. İstediği zaman geri alabilir."
              {...register('marketingConsent')}
            />
          </div>
        </fieldset>
        {customer ? (
          <div className="border-t border-border pt-5">
            <DescriptionList
              items={[
                {
                  term: 'Aydınlatma',
                  value: customer.kvkkNoticeAcceptedAt
                    ? formatDateTimeShort(customer.kvkkNoticeAcceptedAt)
                    : 'Sunulmadı',
                },
                {
                  term: 'Pazarlama izni',
                  value: customer.marketingConsentAt
                    ? formatDateTimeShort(customer.marketingConsentAt)
                    : 'Yok',
                },
                { term: 'Sipariş sayısı', value: customer.orderCount },
                {
                  term: 'İletişim',
                  value: (
                    <span className="flex flex-col gap-1">
                      {customer.phone ? (
                        <span className="inline-flex items-center gap-1.5">
                          <Phone className="size-3.5 text-muted" aria-hidden />
                          {customer.phone}
                        </span>
                      ) : null}
                      {customer.email ? (
                        <span className="inline-flex items-center gap-1.5">
                          <Mail className="size-3.5 text-muted" aria-hidden />
                          {customer.email}
                        </span>
                      ) : null}
                    </span>
                  ),
                },
              ]}
            />
          </div>
        ) : null}
      </form>
      <ConfirmDialog
        open={erase}
        onClose={() => setErase(false)}
        onConfirm={() => void anonymize()}
        loading={erasing}
        title="Kişisel veriler silinsin mi?"
        confirmLabel="Kalıcı olarak sil"
        description="Ad, telefon, e-posta, not ve pazarlama izni kalıcı olarak silinir; bu işlem geri alınamaz. Sipariş ve ödeme kayıtları yasal saklama için anonim olarak korunur."
      />
    </Drawer>
  );
}
