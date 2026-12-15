'use client';

import { Eye, KeyRound, LifeBuoy, Pause, Pencil, Play, Plug, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import type {
  PlatformTenantDetail,
  SupportAccessView,
  SupportOverview,
  TokenLinkResponse,
} from '@cosmospos/types';
import { useSession } from '../../../../../components/session/session-provider';
import { Alert } from '../../../../../components/ui/alert';
import { Badge, StatusPill } from '../../../../../components/ui/badge';
import { Button, buttonClass } from '../../../../../components/ui/button';
import { OneTimeLink } from '../../../../../components/ui/copy-field';
import { FormField, Input, Select, Textarea } from '../../../../../components/ui/form';
import {
  DescriptionList,
  ErrorState,
  ForbiddenState,
  PageHeader,
  Skeleton,
} from '../../../../../components/ui/layout';
import { ConfirmDialog, Modal, useToast } from '../../../../../components/ui/overlay';
import { auditActionLabel } from '../../../../../lib/audit';
import { api } from '../../../../../lib/auth-client';
import { formatDate, formatDateTimeShort, formatRelative } from '../../../../../lib/format';
import { SUPPORT_STATE } from '../../../../../lib/support';
import { errorMessage, fieldErrors, useApi } from '../../../../../lib/use-api';

export default function TenantDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useSession();
  const toast = useToast();
  const allowed = can('platform.tenants.manage');
  const detail = useApi<PlatformTenantDetail>(allowed ? `/platform/tenants/${id}` : null);
  const supportAllowed = can('platform.support_access');
  const grants = useApi<SupportAccessView[]>(supportAllowed ? '/platform/support-access' : null);
  const [modal, setModal] = useState<'rename' | 'suspend' | 'reactivate' | 'support' | null>(null);
  const [link, setLink] = useState<TokenLinkResponse | null>(null);
  const [showOverview, setShowOverview] = useState(false);
  if (!allowed) return <ForbiddenState />;
  if (detail.error) return <ErrorState message={detail.error.message} onRetry={detail.reload} />;
  const t = detail.data;
  const tenantGrants = grants.data?.filter((g) => g.tenantId === id) ?? [];
  const pending = tenantGrants.find((g) => g.state === 'requested');
  const activeGrant = tenantGrants.find((g) => g.state === 'active');
  const reload = async () => {
    await Promise.all([detail.reload(), grants.reload()]);
  };

  const reissue = async (userId: string) => {
    try {
      setLink(
        await api<TokenLinkResponse>(`/platform/tenants/${id}/owners/${userId}/invitation-link`, {
          method: 'POST',
        }),
      );
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const cancelGrant = async (g: SupportAccessView) => {
    try {
      await api(`/platform/support-access/${g.id}/cancel`, { method: 'POST' });
      toast.success(g.state === 'active' ? 'Destek erişimi sonlandırıldı.' : 'Talep iptal edildi.');
      setShowOverview(false);
      await reload();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Restoranlar', href: '/admin/tenants' }, { label: t?.name ?? '…' }]}
        title={t ? t.name : <Skeleton className="h-8 w-56" />}
        meta={
          t ? (
            <>
              <StatusPill status={t.status} />
              {t.subscription ? <Badge tone="primary">{t.subscription.plan.name}</Badge> : null}
              {t.isDemo ? <Badge tone="warning">Demo</Badge> : null}
              <span className="font-mono text-xs text-muted">{t.slug}</span>
            </>
          ) : null
        }
        actions={
          t ? (
            <>
              <Link href={`/admin/tenants/${id}/integrations`} className={buttonClass('secondary')}>
                <Plug className="size-4" aria-hidden />
                Entegrasyonlar
              </Link>
              <Button
                variant="secondary"
                icon={<Pencil className="size-4" aria-hidden />}
                onClick={() => setModal('rename')}
              >
                Düzenle
              </Button>
              {t.status === 'suspended' ? (
                <Button
                  icon={<Play className="size-4" aria-hidden />}
                  onClick={() => setModal('reactivate')}
                >
                  Yeniden etkinleştir
                </Button>
              ) : (
                <Button
                  variant="danger"
                  icon={<Pause className="size-4" aria-hidden />}
                  onClick={() => setModal('suspend')}
                >
                  Askıya al
                </Button>
              )}
            </>
          ) : null
        }
      />
      {!t ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Skeleton className="h-64 rounded-card-lg" />
          <Skeleton className="h-64 rounded-card-lg" />
        </div>
      ) : (
        <div className="space-y-6">
          {t.status === 'suspended' ? (
            <Alert tone="danger" title="Restoran askıda">
              {t.suspendReason ?? 'Gerekçe girilmedi.'}{' '}
              {t.suspendedAt ? `(${formatDateTimeShort(t.suspendedAt)})` : ''}
            </Alert>
          ) : null}
          <div className="grid gap-6 lg:grid-cols-2">
            <Panel title="Hesap bilgileri">
              <DescriptionList
                items={[
                  { term: 'Ticari unvan', value: t.legalName ?? '—' },
                  { term: 'Kayıt tarihi', value: formatDate(t.createdAt) },
                  {
                    term: 'Abonelik',
                    value: t.subscription ? <StatusPill status={t.subscription.status} /> : '—',
                  },
                  {
                    term: 'Deneme bitişi',
                    value: t.subscription?.trialEndsAt
                      ? formatDate(t.subscription.trialEndsAt)
                      : '—',
                  },
                  { term: 'Şube', value: t.branchCount },
                  {
                    term: 'Kullanıcı / aktif personel',
                    value: `${t.userCount} / ${t.activeEmployeeCount}`,
                  },
                ]}
              />
            </Panel>
            <Panel title="İşletme sahipleri">
              <ul className="divide-y divide-border">
                {t.owners.map((o) => (
                  <li
                    key={o.id}
                    className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{o.fullName}</span>
                      <span className="block truncate text-xs text-muted">
                        {o.email} ·{' '}
                        {o.lastLoginAt
                          ? `son giriş ${formatRelative(o.lastLoginAt)}`
                          : 'henüz giriş yapmadı'}
                      </span>
                    </span>
                    <StatusPill status={o.status} />
                    {o.status === 'invited' ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={<KeyRound className="size-4" aria-hidden />}
                        onClick={() => void reissue(o.id)}
                      >
                        Davet bağlantısı
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </Panel>
          </div>

          {supportAllowed ? (
            <Panel
              title="Destek erişimi"
              description="Restoran verilerine yalnızca işletmenin onayladığı süre boyunca, salt okunur bakılabilir. Her görüntüleme denetim kaydına yazılır."
              action={
                !pending && !t.supportAccess ? (
                  <Button
                    size="sm"
                    icon={<LifeBuoy className="size-4" aria-hidden />}
                    onClick={() => setModal('support')}
                  >
                    Erişim iste
                  </Button>
                ) : null
              }
            >
              {t.supportAccess ? (
                <div className="flex flex-wrap items-center gap-3 rounded-xl border border-success/30 bg-success/10 p-4">
                  <ShieldCheck className="size-5 text-success" aria-hidden />
                  <p className="min-w-0 flex-1 text-sm">
                    Onaylı erişim açık · bitiş {formatDateTimeShort(t.supportAccess.expiresAt)}
                  </p>
                  <Button
                    size="sm"
                    icon={<Eye className="size-4" aria-hidden />}
                    onClick={() => setShowOverview(true)}
                  >
                    Özeti görüntüle
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => activeGrant && void cancelGrant(activeGrant)}
                    disabled={!activeGrant}
                  >
                    Sonlandır
                  </Button>
                </div>
              ) : pending ? (
                <div className="flex flex-wrap items-center gap-3 rounded-xl border border-warning/30 bg-warning/10 p-4">
                  <p className="min-w-0 flex-1 text-sm">
                    İşletmenin onayı bekleniyor ({pending.durationHours} saat istendi).
                  </p>
                  <Button size="sm" variant="secondary" onClick={() => void cancelGrant(pending)}>
                    Talebi iptal et
                  </Button>
                </div>
              ) : null}
              {tenantGrants.length ? (
                <ul className="mt-4 divide-y divide-border text-sm">
                  {tenantGrants.slice(0, 5).map((g) => (
                    <li key={g.id} className="flex flex-wrap items-center gap-2 py-2.5">
                      <Badge tone={SUPPORT_STATE[g.state].tone}>
                        {SUPPORT_STATE[g.state].label}
                      </Badge>
                      <span className="min-w-0 flex-1 truncate text-muted">{g.reason}</span>
                      <span className="text-xs tabular-nums text-muted">
                        {formatDateTimeShort(g.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : !t.supportAccess && !pending ? (
                <p className="text-sm text-muted">
                  Bu restoran için destek erişimi talebi yapılmadı.
                </p>
              ) : null}
              {showOverview ? (
                <SupportOverviewPanel tenantId={id} onClose={() => setShowOverview(false)} />
              ) : null}
            </Panel>
          ) : null}

          <Panel
            title="Platform işlemleri"
            description="Bu restoran üzerinde platform yöneticilerinin yaptığı son işlemler."
          >
            {t.platformActivity.length ? (
              <ul className="divide-y divide-border text-sm">
                {t.platformActivity.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-3 py-2.5">
                    <span>{auditActionLabel(a.action)}</span>
                    <span className="text-xs tabular-nums text-muted">
                      {formatDateTimeShort(a.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">Kayıt yok.</p>
            )}
          </Panel>
        </div>
      )}

      {t && modal === 'rename' ? (
        <RenameModal tenant={t} onClose={() => setModal(null)} onDone={reload} />
      ) : null}
      {t && modal === 'suspend' ? (
        <SuspendModal tenant={t} onClose={() => setModal(null)} onDone={reload} />
      ) : null}
      {t && modal === 'support' ? (
        <SupportRequestModal tenant={t} onClose={() => setModal(null)} onDone={reload} />
      ) : null}
      <ConfirmDialog
        open={modal === 'reactivate'}
        onClose={() => setModal(null)}
        tone="primary"
        title="Restoran yeniden etkinleştirilsin mi?"
        confirmLabel="Etkinleştir"
        description="Kullanıcılar tekrar giriş yapabilir ve restoran sipariş almaya başlar."
        onConfirm={async () => {
          try {
            await api(`/platform/tenants/${id}/reactivate`, { method: 'POST' });
            toast.success('Restoran yeniden etkinleştirildi.');
            setModal(null);
            await reload();
          } catch (err) {
            toast.error(errorMessage(err));
          }
        }}
      />
      <Modal open={link !== null} onClose={() => setLink(null)} title="Yeni davet bağlantısı">
        {link ? (
          <OneTimeLink
            title="İşletme sahibinin davet bağlantısı"
            url={link.url}
            expiresAt={link.expiresAt}
            emailed={link.emailed}
          />
        ) : null}
      </Modal>
    </>
  );
}

function Panel({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-card-lg border border-border bg-surface p-6 shadow-card">
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">{title}</h2>
          {description ? (
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted">{description}</p>
          ) : null}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

function useSubmit(onDone: () => Promise<void>, onClose: () => void) {
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>, msg: string) => {
    setSaving(true);
    setErrors({});
    setError(null);
    try {
      await fn();
      toast.success(msg);
      onClose();
      await onDone();
    } catch (err) {
      const fe = fieldErrors(err);
      setErrors(fe);
      setError(Object.keys(fe).length ? 'İşaretli alanları kontrol edin.' : errorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  return { saving, errors, error, run };
}

function RenameModal({
  tenant,
  onClose,
  onDone,
}: {
  tenant: PlatformTenantDetail;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const [name, setName] = useState(tenant.name);
  const [legalName, setLegalName] = useState(tenant.legalName ?? '');
  const s = useSubmit(onDone, onClose);
  return (
    <Modal
      open
      onClose={onClose}
      title="Restoranı düzenle"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Vazgeç
          </Button>
          <Button type="submit" form="rename-form" loading={s.saving}>
            Kaydet
          </Button>
        </>
      }
    >
      <form
        id="rename-form"
        className="space-y-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void s.run(
            () =>
              api(`/platform/tenants/${tenant.id}`, {
                method: 'PATCH',
                body: { name: name.trim(), legalName: legalName.trim() || null },
              }),
            'Restoran bilgileri güncellendi.',
          );
        }}
      >
        {s.error ? <Alert tone="danger">{s.error}</Alert> : null}
        <FormField label="İşletme adı" required error={s.errors.name}>
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </FormField>
        <FormField label="Ticari unvan" optional error={s.errors.legalName}>
          <Input value={legalName} onChange={(e) => setLegalName(e.target.value)} />
        </FormField>
      </form>
    </Modal>
  );
}

function SuspendModal({
  tenant,
  onClose,
  onDone,
}: {
  tenant: PlatformTenantDetail;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const s = useSubmit(onDone, onClose);
  return (
    <Modal
      open
      onClose={onClose}
      title={`${tenant.name} askıya alınsın mı?`}
      description="Tüm kullanıcı oturumları kapatılır ve restoran yeni sipariş alamaz. Veriler silinmez."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Vazgeç
          </Button>
          <Button
            variant="dangerSolid"
            type="submit"
            form="suspend-form"
            loading={s.saving}
            disabled={reason.trim().length < 3}
          >
            Askıya al
          </Button>
        </>
      }
    >
      <form
        id="suspend-form"
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void s.run(
            () =>
              api(`/platform/tenants/${tenant.id}/suspend`, {
                method: 'POST',
                body: { reason: reason.trim() },
              }),
            'Restoran askıya alındı.',
          );
        }}
      >
        {s.error ? <Alert tone="danger">{s.error}</Alert> : null}
        <FormField label="Gerekçe" required error={s.errors.reason} hint="Denetim kaydına yazılır.">
          <Textarea
            rows={3}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </FormField>
      </form>
    </Modal>
  );
}

function SupportRequestModal({
  tenant,
  onClose,
  onDone,
}: {
  tenant: PlatformTenantDetail;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [hours, setHours] = useState(4);
  const s = useSubmit(onDone, onClose);
  return (
    <Modal
      open
      onClose={onClose}
      title="Destek erişimi iste"
      description={`${tenant.name} yöneticilerine bildirim gider; onaylarlarsa süre başlar.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Vazgeç
          </Button>
          <Button
            type="submit"
            form="support-form"
            loading={s.saving}
            disabled={reason.trim().length < 10}
          >
            Talep gönder
          </Button>
        </>
      }
    >
      <form
        id="support-form"
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void s.run(
            () =>
              api(`/platform/tenants/${tenant.id}/support-access`, {
                method: 'POST',
                body: { reason: reason.trim(), durationHours: hours },
              }),
            'Talep gönderildi; işletmenin onayı bekleniyor.',
          );
        }}
      >
        {s.error ? <Alert tone="danger">{s.error}</Alert> : null}
        <FormField
          label="Gerekçe"
          required
          error={s.errors.reason}
          hint="İşletme bu metni görür. En az 10 karakter."
        >
          <Textarea
            rows={3}
            maxLength={1000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </FormField>
        <FormField label="İstenen süre" error={s.errors.durationHours}>
          <Select value={hours} onChange={(e) => setHours(Number(e.target.value))}>
            {[1, 2, 4, 8, 12, 24, 48, 72].map((h) => (
              <option key={h} value={h}>
                {h} saat
              </option>
            ))}
          </Select>
        </FormField>
      </form>
    </Modal>
  );
}

function SupportOverviewPanel({ tenantId, onClose }: { tenantId: string; onClose: () => void }) {
  const ov = useApi<SupportOverview>(`/platform/tenants/${tenantId}/support/overview`);
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Restoran özeti (salt okunur)"
      description="Bu görüntüleme işletmenin denetim kayıtlarına yazıldı."
    >
      {ov.error ? (
        <ErrorState message={ov.error.message} onRetry={ov.reload} />
      ) : !ov.data ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        <div className="space-y-6 text-sm">
          <section>
            <h3 className="mb-2 font-semibold">Şubeler</h3>
            <ul className="divide-y divide-border rounded-xl border border-border">
              {ov.data.branches.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
                  <span className="font-medium">{b.name}</span>
                  <span className="text-xs text-muted">
                    {b.city ?? '—'} · {b.timezone} · {b.currency}
                  </span>
                  <span className="ml-auto">
                    <StatusPill status={b.isActive ? 'active' : 'inactive'} />
                  </span>
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h3 className="mb-2 font-semibold">Kullanıcılar ({ov.data.users.length})</h3>
            <ul className="divide-y divide-border rounded-xl border border-border">
              {ov.data.users.map((u) => (
                <li key={u.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{u.fullName}</span>
                    <span className="block text-xs text-muted">
                      {u.roles.map((r) => r.name).join(', ') || 'Rol yok'}
                    </span>
                  </span>
                  {u.mfaEnabled ? <Badge tone="success">2FA</Badge> : null}
                  <StatusPill status={u.status} />
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h3 className="mb-2 font-semibold">Son işlemler</h3>
            <ul className="divide-y divide-border rounded-xl border border-border">
              {ov.data.recentAudit.map((a) => (
                <li key={a.id} className="flex justify-between gap-3 px-4 py-2">
                  <span>{auditActionLabel(a.action)}</span>
                  <span className="text-xs tabular-nums text-muted">
                    {formatDateTimeShort(a.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </Modal>
  );
}
