'use client';

import { Lock, Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { PermissionView, RoleView } from '@cosmospos/types';
import { useSession } from '../../../../../components/session/session-provider';
import { Alert } from '../../../../../components/ui/alert';
import { Badge } from '../../../../../components/ui/badge';
import { Button } from '../../../../../components/ui/button';
import { FormField, Input, Textarea } from '../../../../../components/ui/form';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingRows,
} from '../../../../../components/ui/layout';
import { ConfirmDialog, Drawer, IconButton, useToast } from '../../../../../components/ui/overlay';
import { api } from '../../../../../lib/auth-client';
import { confirmDiscard, useUnsavedChangesWarning } from '../../../../../lib/forms';
import { slugify } from '../../../../../lib/slug';
import { errorMessage, fieldErrors, useApi } from '../../../../../lib/use-api';

const GROUP_LABELS: Record<string, string> = {
  tenant: 'İşletme',
  branch: 'Şubeler',
  staff: 'Personel ve vardiya',
  security: 'Güvenlik',
  menu: 'Menü',
  tables: 'Masalar ve QR',
  orders: 'Siparişler',
  kitchen: 'Mutfak',
  service: 'Servis',
  pos: 'Kasa ve ödeme',
  inventory: 'Stok ve reçete',
  customers: 'Müşteriler',
  reports: 'Raporlar',
  integrations: 'Online platformlar',
  billing: 'Abonelik',
  notifications: 'Bildirimler',
};

export default function RolesPage() {
  const { can } = useSession();
  const toast = useToast();
  const roles = useApi<RoleView[]>(can('role.manage') ? '/roles' : null);
  const catalog = useApi<PermissionView[]>(can('role.manage') ? '/roles/permissions' : null);
  const [editing, setEditing] = useState<RoleView | 'new' | null>(null);
  const [deleting, setDeleting] = useState<RoleView | null>(null);
  const [busy, setBusy] = useState(false);
  if (!can('role.manage')) return <ForbiddenState />;

  const error = roles.error ?? catalog.error;
  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await api(`/roles/${deleting.id}`, { method: 'DELETE' });
      toast.success(`“${deleting.name}” rolü silindi.`);
      setDeleting(null);
      await roles.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted">
          Sistem rolleri CosmosPos tarafından tanımlanır ve değiştirilemez. İşletmenize özel roller
          yalnızca sizin sahip olduğunuz yetkileri içerebilir.
        </p>
        <Button
          icon={<Plus className="size-4" aria-hidden />}
          onClick={() => setEditing('new')}
          disabled={!catalog.data}
        >
          Özel rol oluştur
        </Button>
      </div>
      <div className="rounded-card-lg border border-border bg-surface shadow-card">
        {error ? (
          <ErrorState
            message={error.message}
            onRetry={() => void Promise.all([roles.reload(), catalog.reload()])}
          />
        ) : !roles.data ? (
          <div className="px-6 py-4">
            <LoadingRows />
          </div>
        ) : roles.data.length === 0 ? (
          <EmptyState icon={ShieldCheck} title="Rol yok" />
        ) : (
          <ul className="divide-y divide-border">
            {roles.data.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-4 px-4 py-4 sm:px-6">
                <span
                  className={`grid size-10 shrink-0 place-items-center rounded-xl ${r.isSystem ? 'bg-surface-muted text-muted' : 'bg-primary/10 text-primary'}`}
                >
                  {r.isSystem ? (
                    <Lock className="size-4" aria-hidden />
                  ) : (
                    <ShieldCheck className="size-4" aria-hidden />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {r.name}
                    {r.isSystem ? (
                      <Badge>Sistem rolü</Badge>
                    ) : (
                      <Badge tone="primary">Özel rol</Badge>
                    )}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-muted">
                    {r.description ?? <span className="font-mono">{r.key}</span>}
                  </p>
                </div>
                <div className="flex items-center gap-4 text-xs text-muted">
                  <span className="tabular-nums">{r.permissions.length} yetki</span>
                  <span className="tabular-nums">{r.assignedUsers} kullanıcı</span>
                </div>
                <div className="flex items-center gap-1">
                  <IconButton
                    label={
                      r.isSystem ? `${r.name} yetkilerini görüntüle` : `${r.name} rolünü düzenle`
                    }
                    onClick={() => setEditing(r)}
                  >
                    <Pencil className="size-4" aria-hidden />
                  </IconButton>
                  {!r.isSystem ? (
                    <IconButton
                      label={`${r.name} rolünü sil`}
                      onClick={() => setDeleting(r)}
                      disabled={r.assignedUsers > 0}
                      title={
                        r.assignedUsers > 0 ? 'Atanmış kullanıcısı olan rol silinemez' : undefined
                      }
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </IconButton>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      {editing && catalog.data ? (
        <RoleDrawer
          role={editing === 'new' ? null : editing}
          catalog={catalog.data}
          onClose={() => setEditing(null)}
          onSaved={async (msg) => {
            setEditing(null);
            toast.success(msg);
            await roles.reload();
          }}
        />
      ) : null}
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={() => void remove()}
        loading={busy}
        title="Rol silinsin mi?"
        confirmLabel="Rolü sil"
        description={`“${deleting?.name ?? ''}” rolü kalıcı olarak silinecek. Bu işlem denetim kaydına yazılır.`}
      />
    </div>
  );
}

function RoleDrawer({
  role,
  catalog,
  onClose,
  onSaved,
}: {
  role: RoleView | null;
  catalog: PermissionView[];
  onClose: () => void;
  onSaved: (msg: string) => Promise<void>;
}) {
  const { can } = useSession();
  const readOnly = role?.isSystem ?? false;
  const [name, setName] = useState(role?.name ?? '');
  const [key, setKey] = useState(role?.key ?? '');
  const [keyTouched, setKeyTouched] = useState(Boolean(role));
  const [description, setDescription] = useState(role?.description ?? '');
  const [perms, setPerms] = useState<Set<string>>(new Set(role?.permissions ?? []));
  const [dirty, setDirty] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useUnsavedChangesWarning(dirty);

  const groups = useMemo(() => {
    const m = new Map<string, PermissionView[]>();
    for (const p of catalog) m.set(p.group, [...(m.get(p.group) ?? []), p]);
    return [...m.entries()];
  }, [catalog]);

  const toggle = (k: string, on: boolean) => {
    setDirty(true);
    setPerms((prev) => {
      const next = new Set(prev);
      if (on) next.add(k);
      else next.delete(k);
      return next;
    });
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setErrors({});
    const body = {
      name: name.trim(),
      description: description.trim() || null,
      permissions: [...perms],
    };
    try {
      if (role) await api(`/roles/${role.id}`, { method: 'PATCH', body });
      else await api('/roles', { method: 'POST', body: { ...body, key: key.replace(/-/g, '_') } });
      setDirty(false);
      await onSaved(role ? 'Rol güncellendi.' : 'Rol oluşturuldu.');
    } catch (err) {
      const fe = fieldErrors(err);
      setErrors(fe);
      setError(Object.keys(fe).length ? 'İşaretli alanları kontrol edin.' : errorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  const close = () => confirmDiscard(dirty) && onClose();

  return (
    <Drawer
      open
      onClose={close}
      title={role ? role.name : 'Yeni özel rol'}
      description={
        readOnly ? 'Sistem rolü — yalnızca görüntülenebilir.' : `${perms.size} yetki seçili`
      }
      footer={
        readOnly ? (
          <Button variant="secondary" onClick={onClose}>
            Kapat
          </Button>
        ) : (
          <>
            <Button variant="secondary" onClick={close}>
              Vazgeç
            </Button>
            <Button type="submit" form="role-form" loading={saving} disabled={perms.size === 0}>
              {role ? 'Kaydet' : 'Rolü oluştur'}
            </Button>
          </>
        )
      }
    >
      <form id="role-form" onSubmit={save} noValidate className="space-y-6">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <fieldset disabled={readOnly} className="grid gap-4 sm:grid-cols-2">
          <FormField label="Rol adı" required error={errors.name}>
            <Input
              value={name}
              onChange={(e) => {
                setDirty(true);
                setName(e.target.value);
                if (!keyTouched) setKey(slugify(e.target.value).replace(/-/g, '_'));
              }}
            />
          </FormField>
          <FormField
            label="Anahtar"
            required
            error={errors.key}
            hint={role ? 'Sonradan değiştirilemez.' : 'Küçük harf, rakam ve alt çizgi.'}
          >
            <Input
              value={key}
              disabled={Boolean(role)}
              className="font-mono"
              onChange={(e) => {
                setDirty(true);
                setKeyTouched(true);
                setKey(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''));
              }}
            />
          </FormField>
          <FormField label="Açıklama" optional error={errors.description} className="sm:col-span-2">
            <Textarea
              rows={2}
              value={description}
              onChange={(e) => {
                setDirty(true);
                setDescription(e.target.value);
              }}
            />
          </FormField>
        </fieldset>

        <div className="space-y-4">
          <h3 className="text-sm font-semibold">Yetkiler</h3>
          {groups.map(([group, items]) => {
            const selectable = items.filter((p) => can(p.key, null));
            const allOn = selectable.length > 0 && selectable.every((p) => perms.has(p.key));
            return (
              <fieldset key={group} className="rounded-xl border border-border">
                <legend className="sr-only">{GROUP_LABELS[group] ?? group}</legend>
                <div className="flex items-center justify-between gap-3 border-b border-border bg-surface-muted/60 px-4 py-2.5">
                  <span className="text-sm font-semibold">{GROUP_LABELS[group] ?? group}</span>
                  {!readOnly && selectable.length > 0 ? (
                    <button
                      type="button"
                      className="cursor-pointer rounded text-xs font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary"
                      onClick={() => selectable.forEach((p) => toggle(p.key, !allOn))}
                    >
                      {allOn ? 'Tümünü kaldır' : 'Tümünü seç'}
                    </button>
                  ) : null}
                </div>
                <ul className="divide-y divide-border">
                  {items.map((p) => {
                    const held = can(p.key, null);
                    return (
                      <li key={p.key}>
                        <label
                          className={`flex items-start gap-3 px-4 py-2.5 ${readOnly || !held ? 'cursor-not-allowed' : 'cursor-pointer hover:bg-surface-muted/40'}`}
                        >
                          <input
                            type="checkbox"
                            className="mt-0.5 size-[18px] accent-[var(--orb-primary)]"
                            checked={perms.has(p.key)}
                            disabled={readOnly || (!held && !perms.has(p.key))}
                            onChange={(e) => toggle(p.key, e.target.checked)}
                          />
                          <span className="min-w-0">
                            <span className="block text-sm">{p.description}</span>
                            <span className="block font-mono text-[11px] text-muted">
                              {p.key}
                              {!held && !readOnly ? ' · sizde bu yetki yok' : ''}
                            </span>
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </fieldset>
            );
          })}
        </div>
      </form>
    </Drawer>
  );
}
