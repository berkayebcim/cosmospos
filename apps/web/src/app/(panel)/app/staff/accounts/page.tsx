'use client';

import {
  AtSign,
  ChefHat,
  ConciergeBell,
  IdCard,
  KeyRound,
  LayoutDashboard,
  Link2,
  Mail,
  MailQuestion,
  MoreHorizontal,
  Plus,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  UsersRound,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { isStaffOnly, PORTAL_ENTRY_PERMISSION } from '@cosmospos/shared';
import type {
  InviteUserResponse,
  RoleView,
  TenantUserView,
  TokenLinkResponse,
} from '@cosmospos/types';
import { useBranches } from '../../../../../components/shell/branch-context';
import { useSession } from '../../../../../components/session/session-provider';
import { FilterStat } from '../../../../../components/staff/filter-stat';
import {
  SetPasswordModal,
  StaffProfileModal,
} from '../../../../../components/staff/staff-profile-modal';
import { Alert } from '../../../../../components/ui/alert';
import { Badge, StatusPill } from '../../../../../components/ui/badge';
import { Button } from '../../../../../components/ui/button';
import { OneTimeLink } from '../../../../../components/ui/copy-field';
import {
  DataTable,
  FilterBar,
  SearchInput,
  Segmented,
  type Column,
} from '../../../../../components/ui/data';
import { FormField, Input, Select } from '../../../../../components/ui/form';
import {
  Avatar,
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingRows,
} from '../../../../../components/ui/layout';
import {
  ConfirmDialog,
  DropdownMenu,
  IconButton,
  Modal,
  useToast,
} from '../../../../../components/ui/overlay';
import { api } from '../../../../../lib/auth-client';
import { formatRelative } from '../../../../../lib/format';
import { errorMessage, useApi } from '../../../../../lib/use-api';

/** Which screen an account opens at sign-in; follows the server's rule (duty). */
type Area = 'management' | 'waiter' | 'kitchen';
type Filter = 'all' | Area | 'invited' | 'disabled';

const AREA: Record<Area, { label: string; tone: 'primary' | 'info' | 'success' }> = {
  management: { label: 'Yönetim paneli', tone: 'primary' },
  waiter: { label: 'Garson ekranı', tone: 'info' },
  kitchen: { label: 'Mutfak ekranı', tone: 'success' },
};

function areaOf(user: TenantUserView, roles: Map<string, RoleView>): Area {
  const perms = new Set(user.assignments.flatMap((a) => roles.get(a.roleId)?.permissions ?? []));
  if (!isStaffOnly(perms)) return 'management';
  return perms.has(PORTAL_ENTRY_PERMISSION.waiter) ? 'waiter' : 'kitchen';
}

interface Assignment {
  roleId: string;
  branchId: string | null;
}

export default function AccountsPage() {
  const { can, me } = useSession();
  const toast = useToast();
  const users = useApi<TenantUserView[]>(can('employee.manage') ? '/users' : null);
  const roles = useApi<RoleView[]>(can('employee.manage') ? '/roles' : null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [inviting, setInviting] = useState(false);
  const [creating, setCreating] = useState(false);
  const [settingPassword, setSettingPassword] = useState<TenantUserView | null>(null);
  const [editingRoles, setEditingRoles] = useState<TenantUserView | null>(null);
  const [link, setLink] = useState<{ title: string; link: TokenLinkResponse } | null>(null);
  const [disable, setDisable] = useState<TenantUserView | null>(null);
  const [busy, setBusy] = useState(false);

  const roleMap = useMemo(() => new Map((roles.data ?? []).map((r) => [r.id, r])), [roles.data]);
  const withArea = useMemo(
    () => (users.data ?? []).map((u) => ({ user: u, area: areaOf(u, roleMap) })),
    [users.data, roleMap],
  );
  const counts = useMemo(() => {
    const c = { management: 0, waiter: 0, kitchen: 0, invited: 0, disabled: 0 };
    for (const { user, area } of withArea) {
      if (user.status === 'disabled') c.disabled += 1;
      else {
        c[area] += 1;
        if (user.status === 'invited') c.invited += 1;
      }
    }
    return c;
  }, [withArea]);
  const areaById = useMemo(
    () => new Map(withArea.map(({ user, area }) => [user.id, area])),
    [withArea],
  );
  const rows = useMemo(() => {
    const q = search.toLocaleLowerCase('tr-TR');
    return withArea
      .filter(({ user: u, area }) => {
        if (filter === 'disabled') return u.status === 'disabled';
        if (filter === 'invited') return u.status === 'invited';
        if (filter !== 'all' && (area !== filter || u.status === 'disabled')) return false;
        return true;
      })
      .map(({ user }) => user)
      .filter(
        (u) =>
          !q ||
          u.fullName.toLocaleLowerCase('tr-TR').includes(q) ||
          (u.email ?? '').includes(q) ||
          (u.username ?? '').includes(q),
      );
  }, [withArea, search, filter]);
  const ready = Boolean(users.data && roles.data);
  const toggle = (f: Filter) => setFilter((cur) => (cur === f ? 'all' : f));

  if (!can('employee.manage')) return <ForbiddenState />;

  const issueLink = async (u: TenantUserView) => {
    const invited = u.status === 'invited';
    try {
      const res = await api<TokenLinkResponse>(
        `/users/${u.id}/${invited ? 'invitation-link' : 'password-reset-link'}`,
        { method: 'POST' },
      );
      setLink({
        title: invited
          ? `${u.fullName} için yeni davet bağlantısı`
          : `${u.fullName} için şifre sıfırlama bağlantısı`,
        link: res,
      });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const setStatus = async (u: TenantUserView, status: 'active' | 'disabled') => {
    setBusy(true);
    try {
      await api(`/users/${u.id}`, { method: 'PATCH', body: { status } });
      toast.success(
        status === 'disabled'
          ? 'Hesap devre dışı bırakıldı; açık oturumları kapatıldı.'
          : 'Hesap yeniden etkinleştirildi.',
      );
      setDisable(null);
      await users.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<TenantUserView>[] = [
    {
      key: 'user',
      header: 'Kullanıcı',
      cell: (u) => (
        <span className="flex items-center gap-3">
          <Avatar name={u.fullName} />
          <span className="min-w-0">
            <span className="flex items-center gap-2 truncate font-medium text-foreground">
              {u.fullName}
              {u.id === me.user.id ? <Badge tone="primary">Siz</Badge> : null}
            </span>
            <span className="flex items-center gap-1 truncate text-xs text-muted">
              {u.username ? (
                <>
                  <AtSign className="size-3 shrink-0" aria-hidden />
                  <span className="sr-only">Kullanıcı adı: </span>
                  <span className="truncate">{u.username}</span>
                </>
              ) : (
                <>
                  <Mail className="size-3 shrink-0" aria-hidden />
                  {u.email}
                </>
              )}
            </span>
          </span>
        </span>
      ),
    },
    {
      key: 'area',
      header: 'Açtığı ekran',
      cell: (u) => {
        const area = areaById.get(u.id) ?? 'management';
        return (
          <Badge tone={AREA[area].tone} dot>
            {AREA[area].label}
          </Badge>
        );
      },
    },
    {
      key: 'roles',
      header: 'Görev ve şube',
      cell: (u) => (
        <span className="flex flex-wrap gap-1">
          {u.assignments.map((a) => (
            <Badge key={`${a.roleId}-${a.branchId}`}>
              {a.roleName}
              {a.branchName ? ` · ${a.branchName}` : ''}
            </Badge>
          ))}
        </span>
      ),
    },
    {
      key: 'card',
      header: 'Personel kartı',
      cell: (u) =>
        u.employee ? (
          <span className="inline-flex items-center gap-1.5 text-sm">
            <IdCard className="size-3.5 text-muted" aria-hidden />
            {u.employee.branchName}
            {u.employee.isActive ? null : <Badge>Pasif</Badge>}
          </span>
        ) : (
          <span className="text-muted">Yok</span>
        ),
      hideOnMobile: true,
    },
    {
      key: 'mfa',
      header: '2FA',
      cell: (u) =>
        u.mfaEnabled ? (
          <span className="inline-flex items-center gap-1 text-sm text-success">
            <ShieldCheck className="size-4" aria-hidden />
            Açık
          </span>
        ) : (
          <span className="text-muted">Kapalı</span>
        ),
      hideOnMobile: true,
    },
    {
      key: 'last',
      header: 'Son giriş',
      cell: (u) =>
        u.lastLoginAt ? formatRelative(u.lastLoginAt) : <span className="text-muted">Hiç</span>,
      hideOnMobile: true,
    },
    { key: 'status', header: 'Durum', cell: (u) => <StatusPill status={u.status} /> },
  ];

  return (
    <div className="rounded-card-lg border border-border bg-surface shadow-card">
      <div className="grid gap-3 border-b border-border p-4 sm:grid-cols-2 xl:grid-cols-4">
        <FilterStat
          label="Yönetim paneli"
          value={ready ? counts.management : null}
          hint="Müdür, kasiyer ve diğer roller"
          icon={LayoutDashboard}
          active={filter === 'management'}
          onClick={() => toggle('management')}
        />
        <FilterStat
          label="Garson ekranı"
          value={ready ? counts.waiter : null}
          hint="Yalnızca garson ekranını açar"
          icon={ConciergeBell}
          tone="info"
          active={filter === 'waiter'}
          onClick={() => toggle('waiter')}
        />
        <FilterStat
          label="Mutfak ekranı"
          value={ready ? counts.kitchen : null}
          hint="Yalnızca mutfak ekranını açar"
          icon={ChefHat}
          tone="success"
          active={filter === 'kitchen'}
          onClick={() => toggle('kitchen')}
        />
        <FilterStat
          label="Davet bekleyen"
          value={ready ? counts.invited : null}
          hint={ready ? `${counts.disabled} devre dışı hesap` : undefined}
          icon={MailQuestion}
          tone="warning"
          active={filter === 'invited'}
          onClick={() => toggle('invited')}
        />
      </div>
      <FilterBar
        actions={
          <>
            <Button
              variant="secondary"
              icon={<UserPlus className="size-4" aria-hidden />}
              onClick={() => setInviting(true)}
            >
              E-postayla davet et
            </Button>
            <Button
              icon={<Plus className="size-4" aria-hidden />}
              onClick={() => setCreating(true)}
            >
              Personel profili oluştur
            </Button>
          </>
        }
      >
        <SearchInput value={search} onChange={setSearch} label="Kullanıcı ara" />
        <Segmented
          label="Hesap durumu"
          value={filter === 'disabled' ? 'disabled' : 'open'}
          onChange={(v) => setFilter(v === 'disabled' ? 'disabled' : 'all')}
          options={[
            { value: 'open', label: 'Kullanımda' },
            { value: 'disabled', label: `Devre dışı (${counts.disabled})` },
          ]}
        />
      </FilterBar>
      {users.error ? (
        <ErrorState message={users.error.message} onRetry={users.reload} />
      ) : !users.data ? (
        <div className="px-6 py-4">
          <LoadingRows />
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={UsersRound}
          title="Eşleşen hesap yok"
          description="Farklı bir ad deneyin ya da üstteki filtreyi kaldırın."
        />
      ) : (
        <DataTable
          caption="Panel hesapları"
          columns={columns}
          rows={rows}
          rowKey={(u) => u.id}
          rowActions={(u) =>
            u.id === me.user.id ? null : (
              <DropdownMenu
                label={`${u.fullName} için işlemler`}
                trigger={
                  <span className="inline-grid size-9 place-items-center rounded-lg text-muted hover:bg-surface-muted hover:text-foreground">
                    <MoreHorizontal className="size-4" aria-hidden />
                  </span>
                }
                items={[
                  {
                    label: 'Rolleri düzenle',
                    icon: <ShieldCheck className="size-4 text-muted" aria-hidden />,
                    onSelect: () => setEditingRoles(u),
                  },
                  ...(u.status === 'disabled'
                    ? [
                        {
                          label: 'Yeniden etkinleştir',
                          icon: <UserCheck className="size-4 text-muted" aria-hidden />,
                          onSelect: () => void setStatus(u, 'active'),
                        },
                      ]
                    : [
                        u.username
                          ? {
                              label: 'Yeni şifre belirle',
                              icon: <KeyRound className="size-4 text-muted" aria-hidden />,
                              onSelect: () => setSettingPassword(u),
                            }
                          : {
                              label:
                                u.status === 'invited'
                                  ? 'Yeni davet bağlantısı'
                                  : 'Şifre sıfırlama bağlantısı',
                              icon: <Link2 className="size-4 text-muted" aria-hidden />,
                              onSelect: () => void issueLink(u),
                            },
                        'separator' as const,
                        {
                          label: 'Devre dışı bırak',
                          danger: true,
                          icon: <UserX className="size-4" aria-hidden />,
                          onSelect: () => setDisable(u),
                        },
                      ]),
                ]}
              />
            )
          }
        />
      )}

      {inviting ? (
        <InviteModal
          roles={roles.data ?? []}
          onClose={() => setInviting(false)}
          onInvited={async (res) => {
            setInviting(false);
            setLink({ title: `${res.user.fullName} davet edildi`, link: res.invitation });
            await users.reload();
          }}
        />
      ) : null}
      {creating ? (
        <StaffProfileModal
          roles={roles.data ?? []}
          onClose={() => setCreating(false)}
          onCreated={users.reload}
        />
      ) : null}
      {settingPassword ? (
        <SetPasswordModal user={settingPassword} onClose={() => setSettingPassword(null)} />
      ) : null}
      {editingRoles ? (
        <RolesModal
          user={editingRoles}
          roles={roles.data ?? []}
          onClose={() => setEditingRoles(null)}
          onSaved={async () => {
            setEditingRoles(null);
            toast.success(
              'Roller güncellendi. Değişiklik kullanıcının bir sonraki isteğinde geçerli olur.',
            );
            await users.reload();
          }}
        />
      ) : null}
      <Modal
        open={Boolean(link)}
        onClose={() => setLink(null)}
        title="Tek kullanımlık bağlantı"
        size="md"
      >
        {link ? (
          <OneTimeLink
            title={link.title}
            url={link.link.url}
            expiresAt={link.link.expiresAt}
            emailed={link.link.emailed}
          />
        ) : null}
      </Modal>
      <ConfirmDialog
        open={Boolean(disable)}
        onClose={() => setDisable(null)}
        onConfirm={() => disable && void setStatus(disable, 'disabled')}
        loading={busy}
        title="Hesap devre dışı bırakılsın mı?"
        confirmLabel="Devre dışı bırak"
        description={
          disable
            ? `${disable.fullName} panele giriş yapamaz ve açık oturumları hemen kapanır. Geçmiş kayıtları korunur.`
            : undefined
        }
      />
    </div>
  );
}

function AssignmentEditor({
  value,
  onChange,
  roles,
}: {
  value: Assignment[];
  onChange: (v: Assignment[]) => void;
  roles: RoleView[];
}) {
  const { branches } = useBranches();
  const { me } = useSession();
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-medium text-foreground">Rol ve şube</legend>
      {value.map((a, i) => (
        <div key={i} className="flex items-end gap-2">
          <div className="grid flex-1 gap-2 sm:grid-cols-2">
            <Select
              aria-label="Rol"
              value={a.roleId}
              onChange={(e) =>
                onChange(value.map((x, j) => (j === i ? { ...x, roleId: e.target.value } : x)))
              }
            >
              <option value="" disabled>
                Rol seçin
              </option>
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Şube"
              value={a.branchId ?? ''}
              onChange={(e) =>
                onChange(
                  value.map((x, j) => (j === i ? { ...x, branchId: e.target.value || null } : x)),
                )
              }
            >
              {me.branchScope === 'all' ? <option value="">Tüm şubeler</option> : null}
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </div>
          {value.length > 1 ? (
            <IconButton
              label="Bu atamayı kaldır"
              onClick={() => onChange(value.filter((_, j) => j !== i))}
            >
              <Trash2 className="size-4" aria-hidden />
            </IconButton>
          ) : null}
        </div>
      ))}
      <Button
        variant="ghost"
        size="sm"
        icon={<Plus className="size-4" aria-hidden />}
        onClick={() =>
          onChange([
            ...value,
            { roleId: '', branchId: me.branchScope === 'all' ? null : (branches[0]?.id ?? null) },
          ])
        }
      >
        Başka bir rol ekle
      </Button>
      <p className="text-xs text-muted">
        Yalnızca kendi yetkilerinizin kapsadığı rolleri atayabilirsiniz. Şube rolü yalnızca o şubede
        geçerlidir.
      </p>
    </fieldset>
  );
}

function InviteModal({
  roles,
  onClose,
  onInvited,
}: {
  roles: RoleView[];
  onClose: () => void;
  onInvited: (res: InviteUserResponse) => Promise<void>;
}) {
  const { me } = useSession();
  const { branches } = useBranches();
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [assignments, setAssignments] = useState<Assignment[]>([
    { roleId: '', branchId: me.branchScope === 'all' ? null : (branches[0]?.id ?? null) },
  ]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (assignments.some((a) => !a.roleId)) return setError('Her atama için bir rol seçin.');
    setSaving(true);
    setError(null);
    try {
      await onInvited(
        await api<InviteUserResponse>('/users/invitations', {
          method: 'POST',
          body: { email, fullName, assignments },
        }),
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Kullanıcı davet et"
      description="Davet edilen kişi tek kullanımlık bağlantıyla kendi şifresini belirler."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Vazgeç
          </Button>
          <Button type="submit" form="invite-form" loading={saving}>
            Davet bağlantısı oluştur
          </Button>
        </>
      }
    >
      <form id="invite-form" onSubmit={submit} className="space-y-4">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <FormField label="Ad soyad" required>
          <Input
            required
            minLength={2}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            autoComplete="off"
          />
        </FormField>
        <FormField label="E-posta" required hint="Kullanıcı bu adresle giriş yapar.">
          <Input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="off"
          />
        </FormField>
        <AssignmentEditor value={assignments} onChange={setAssignments} roles={roles} />
      </form>
    </Modal>
  );
}

function RolesModal({
  user,
  roles,
  onClose,
  onSaved,
}: {
  user: TenantUserView;
  roles: RoleView[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [assignments, setAssignments] = useState<Assignment[]>(
    user.assignments.map((a) => ({ roleId: a.roleId, branchId: a.branchId })),
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (assignments.some((a) => !a.roleId)) return setError('Her atama için bir rol seçin.');
    setSaving(true);
    setError(null);
    try {
      await api(`/users/${user.id}/roles`, { method: 'PUT', body: { assignments } });
      await onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Rolleri düzenle"
      description={`${user.fullName} · ${user.username ?? user.email ?? ''}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Vazgeç
          </Button>
          <Button type="submit" form="roles-form" loading={saving}>
            Kaydet
          </Button>
        </>
      }
    >
      <form id="roles-form" onSubmit={submit} className="space-y-4">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <AssignmentEditor value={assignments} onChange={setAssignments} roles={roles} />
      </form>
    </Modal>
  );
}
