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
  MoreHorizontal,
  Pencil,
  Phone,
  Plus,
  ShieldCheck,
  UserCheck,
  UserMinus,
  UserPlus,
  UserRoundX,
  Users,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { isStaffOnly, PORTAL_ENTRY_PERMISSION } from '@cosmospos/shared';
import type {
  RoleView,
  StaffDirectoryEntry,
  TenantUserView,
  TokenLinkResponse,
} from '@cosmospos/types';
import { useBranches } from '../../../../components/shell/branch-context';
import { useSession } from '../../../../components/session/session-provider';
import { InviteModal, RolesModal } from '../../../../components/staff/account-modals';
import { FilterStat } from '../../../../components/staff/filter-stat';
import {
  SetPasswordModal,
  StaffProfileModal,
} from '../../../../components/staff/staff-profile-modal';
import { Badge, StatusPill } from '../../../../components/ui/badge';
import { Button } from '../../../../components/ui/button';
import { OneTimeLink } from '../../../../components/ui/copy-field';
import {
  DataTable,
  FilterBar,
  SearchInput,
  Segmented,
  type Column,
} from '../../../../components/ui/data';
import { FormField, Input } from '../../../../components/ui/form';
import {
  Avatar,
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingRows,
} from '../../../../components/ui/layout';
import { ConfirmDialog, DropdownMenu, Modal, useToast } from '../../../../components/ui/overlay';
import { api } from '../../../../lib/auth-client';
import { todayIn } from '../../../../lib/business-date';
import { formatDate, formatRelative } from '../../../../lib/format';
import { errorMessage, useApi } from '../../../../lib/use-api';
import { EmployeeDrawer, type EmployeePrefill } from './employee-drawer';

/** Which screen a sign-in account opens; mirrors the server's duty rule. */
type Area = 'management' | 'waiter' | 'kitchen';
type Quick = 'all' | Area | 'nologin';
type State = 'active' | 'invited' | 'inactive' | 'all';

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

interface Person {
  entry: StaffDirectoryEntry;
  name: string;
  area: Area | null;
  state: Exclude<State, 'all'>;
  branchIds: (string | null)[];
}

function toPerson(entry: StaffDirectoryEntry, roles: Map<string, RoleView>): Person {
  const { employee: card, account } = entry;
  const name = card ? `${card.firstName} ${card.lastName}`.trim() : (account?.fullName ?? '');
  const inactive = card ? !card.isActive : account?.status === 'disabled';
  return {
    entry,
    name,
    area: account && account.status !== 'disabled' ? areaOf(account, roles) : null,
    state: inactive ? 'inactive' : account?.status === 'invited' ? 'invited' : 'active',
    branchIds: card ? [card.branchId] : (account?.assignments.map((a) => a.branchId) ?? []),
  };
}

function splitName(full: string): { firstName: string; lastName: string } {
  const parts = full.trim().split(/\s+/);
  const lastName = parts.length > 1 ? parts.pop()! : '';
  return { firstName: parts.join(' '), lastName };
}

export default function StaffPage() {
  const { can, me } = useSession();
  const { selected, branches } = useBranches();
  const toast = useToast();
  const view = can('employee.view');
  const manage = can('employee.manage');
  const directory = useApi<StaffDirectoryEntry[]>(view ? '/employees/directory' : null);
  const roles = useApi<RoleView[]>(view ? '/roles' : null);

  const [search, setSearch] = useState('');
  const [quick, setQuick] = useState<Quick>('all');
  const [state, setState] = useState<State>('active');
  const [adding, setAdding] = useState<'profile' | 'invite' | 'card' | null>(null);
  const [card, setCard] = useState<{
    employee: StaffDirectoryEntry['employee'];
    prefill?: EmployeePrefill;
  } | null>(null);
  const [accountFor, setAccountFor] = useState<StaffDirectoryEntry['employee']>(null);
  const [rolesFor, setRolesFor] = useState<TenantUserView | null>(null);
  const [passwordFor, setPasswordFor] = useState<TenantUserView | null>(null);
  const [pinFor, setPinFor] = useState<StaffDirectoryEntry['employee']>(null);
  const [leaving, setLeaving] = useState<Person | null>(null);
  const [link, setLink] = useState<{ title: string; link: TokenLinkResponse } | null>(null);
  const [busy, setBusy] = useState(false);

  const roleMap = useMemo(() => new Map((roles.data ?? []).map((r) => [r.id, r])), [roles.data]);
  const people = useMemo(
    () =>
      (directory.data ?? [])
        .map((e) => toPerson(e, roleMap))
        .filter((p) => selected === 'all' || p.branchIds.some((b) => b === selected || b === null)),
    [directory.data, roleMap, selected],
  );
  const counts = useMemo(() => {
    const c = { all: 0, management: 0, waiter: 0, kitchen: 0, nologin: 0, invited: 0, inactive: 0 };
    for (const p of people) {
      if (p.state === 'inactive') {
        c.inactive += 1;
        continue;
      }
      c.all += 1;
      if (p.state === 'invited') c.invited += 1;
      if (p.area) c[p.area] += 1;
      if (!p.entry.account) c.nologin += 1;
    }
    return c;
  }, [people]);
  const rows = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('tr-TR');
    return people
      .filter((p) => {
        if (state === 'active' && p.state === 'inactive') return false;
        if (state === 'invited' && p.state !== 'invited') return false;
        if (state === 'inactive' && p.state !== 'inactive') return false;
        if (quick === 'nologin') return !p.entry.account;
        if (quick !== 'all') return p.area === quick;
        return true;
      })
      .filter((p) => {
        if (!q) return true;
        const { employee: c, account: a } = p.entry;
        return [p.name, c?.position, c?.phone, a?.username, a?.email]
          .filter(Boolean)
          .some((v) => v!.toLocaleLowerCase('tr-TR').includes(q));
      })
      .sort(
        (x, y) =>
          Number(x.state === 'inactive') - Number(y.state === 'inactive') ||
          x.name.localeCompare(y.name, 'tr'),
      );
  }, [people, search, state, quick]);

  if (!view) return <ForbiddenState />;

  const reload = () => directory.reload();
  const pickQuick = (q: Quick) => {
    setQuick((cur) => (cur === q ? 'all' : q));
    if (state === 'inactive') setState('active');
  };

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

  /** Leaving staff: the card goes passive (PIN removed) and the sign-in is closed. */
  const deactivate = async (p: Person) => {
    const { employee: c, account: a } = p.entry;
    setBusy(true);
    try {
      if (c?.isActive) {
        await api(`/employees/${c.id}`, { method: 'PATCH', body: { terminatedAt: todayIn() } });
      }
      if (a && a.status !== 'disabled' && a.id !== me.user.id) {
        await api(`/users/${a.id}`, { method: 'PATCH', body: { status: 'disabled' } });
      }
      toast.success('Personel pasife alındı; PIN kodu silindi ve girişi kapatıldı.');
      setLeaving(null);
      await reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const reactivate = async (p: Person, only?: 'account') => {
    const { employee: c, account: a } = p.entry;
    try {
      if (c && !c.isActive && only !== 'account') {
        await api(`/employees/${c.id}`, { method: 'PATCH', body: { isActive: true } });
      }
      if (a?.status === 'disabled') {
        await api(`/users/${a.id}`, { method: 'PATCH', body: { status: 'active' } });
      }
      toast.success(
        only === 'account' ? 'Giriş yeniden açıldı.' : 'Personel yeniden etkinleştirildi.',
      );
      await reload();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const openCard = (p: Person) => {
    const { employee: c, account: a } = p.entry;
    if (c) return setCard({ employee: c });
    if (a) {
      return setCard({
        employee: null,
        prefill: {
          ...splitName(a.fullName),
          userId: a.id,
          branchId: a.assignments.find((x) => x.branchId)?.branchId ?? null,
          position: a.assignments[0]?.roleName ?? null,
        },
      });
    }
  };

  const columns: Column<Person>[] = [
    {
      key: 'name',
      header: 'Personel',
      cell: (p) => {
        const { employee: c, account: a } = p.entry;
        return (
          <span className="flex items-center gap-3">
            <Avatar name={p.name} />
            <span className="min-w-0">
              <span className="flex items-center gap-2 truncate font-medium text-foreground">
                {p.name}
                {a?.id === me.user.id ? <Badge tone="primary">Siz</Badge> : null}
              </span>
              <span className="block truncate text-xs text-muted">
                {c?.position ??
                  a?.assignments.map((x) => x.roleName).join(', ') ??
                  'Görev belirtilmedi'}
              </span>
            </span>
          </span>
        );
      },
    },
    {
      key: 'login',
      header: 'Giriş',
      cell: (p) => {
        const { employee: c, account: a } = p.entry;
        if (a) {
          return (
            <span className="min-w-0 space-y-1">
              <span className="flex items-center gap-1 truncate text-sm">
                {a.username ? (
                  <AtSign className="size-3.5 shrink-0 text-muted" aria-hidden />
                ) : (
                  <Mail className="size-3.5 shrink-0 text-muted" aria-hidden />
                )}
                <span className="sr-only">{a.username ? 'Kullanıcı adı: ' : 'E-posta: '}</span>
                <span className="truncate">{a.username ?? a.email}</span>
              </span>
              <span className="flex flex-wrap gap-1">
                {p.area ? (
                  <Badge tone={AREA[p.area].tone} dot>
                    {AREA[p.area].label}
                  </Badge>
                ) : null}
                {a.status === 'invited' ? <Badge tone="warning">Davet bekliyor</Badge> : null}
                {a.status === 'disabled' ? <Badge tone="danger">Giriş kapalı</Badge> : null}
              </span>
            </span>
          );
        }
        if (manage && c?.isActive) {
          return (
            <Button
              size="sm"
              variant="secondary"
              icon={<UserPlus className="size-3.5" aria-hidden />}
              onClick={(ev) => {
                ev.stopPropagation();
                setAccountFor(c);
              }}
            >
              Giriş ver
            </Button>
          );
        }
        return <span className="text-muted">Giriş yok</span>;
      },
    },
    {
      key: 'branch',
      header: 'Şube',
      cell: (p) => {
        const { employee: c, account: a } = p.entry;
        if (c) return c.branch.name;
        if (a?.assignments.some((x) => !x.branchId)) return 'Tüm şubeler';
        const names = [...new Set(a?.assignments.map((x) => x.branchName).filter(Boolean))];
        return names.length ? names.join(', ') : <span className="text-muted">—</span>;
      },
      hideOnMobile: true,
    },
    {
      key: 'phone',
      header: 'Telefon',
      cell: (p) => {
        const phone = p.entry.employee?.phone;
        return phone ? (
          <a
            href={`tel:${phone.replace(/\s/g, '')}`}
            onClick={(ev) => ev.stopPropagation()}
            className="inline-flex items-center gap-1.5 text-sm hover:text-primary"
          >
            <Phone className="size-3.5 text-muted" aria-hidden />
            {phone}
          </a>
        ) : (
          <span className="text-muted">—</span>
        );
      },
      hideOnMobile: true,
    },
    {
      key: 'pin',
      header: 'PIN',
      cell: (p) => {
        const c = p.entry.employee;
        if (!c) {
          return (
            <span className="inline-flex items-center gap-1 text-xs text-muted">
              <IdCard className="size-3.5" aria-hidden />
              Kart yok
            </span>
          );
        }
        return c.hasPin ? (
          <span className="inline-flex items-center gap-1.5 text-sm">
            <KeyRound className="size-3.5 text-success" aria-hidden />
            Tanımlı
          </span>
        ) : (
          <span className="text-muted">Yok</span>
        );
      },
      hideOnMobile: true,
    },
    {
      key: 'last',
      header: 'Son giriş',
      cell: (p) => {
        const a = p.entry.account;
        if (!a) return <span className="text-muted">—</span>;
        return a.lastLoginAt ? (
          formatRelative(a.lastLoginAt)
        ) : (
          <span className="text-muted">Hiç</span>
        );
      },
      hideOnMobile: true,
    },
    {
      key: 'status',
      header: 'Durum',
      cell: (p) => {
        const c = p.entry.employee;
        if (p.state === 'inactive') {
          return (
            <StatusPill
              status="inactive"
              label={c?.terminatedAt ? `Ayrıldı · ${formatDate(c.terminatedAt)}` : 'Pasif'}
            />
          );
        }
        return <StatusPill status={p.state === 'invited' ? 'invited' : 'active'} />;
      },
    },
  ];

  const actionsFor = (p: Person) => {
    const { employee: c, account: a } = p.entry;
    const self = a?.id === me.user.id;
    type Item = Parameters<typeof DropdownMenu>[0]['items'][number];
    const items: Item[] = [];
    if (c) {
      items.push({
        label: 'Kartı düzenle',
        icon: <Pencil className="size-4 text-muted" aria-hidden />,
        onSelect: () => openCard(p),
      });
    } else {
      items.push({
        label: 'Personel kartı aç',
        icon: <IdCard className="size-4 text-muted" aria-hidden />,
        onSelect: () => openCard(p),
      });
    }
    if (a && !self) {
      items.push({
        label: 'Görevi düzenle',
        icon: <ShieldCheck className="size-4 text-muted" aria-hidden />,
        onSelect: () => setRolesFor(a),
      });
    }
    if (p.state !== 'inactive') {
      if (!a && c) {
        items.push({
          label: 'Giriş hesabı oluştur',
          icon: <UserPlus className="size-4 text-muted" aria-hidden />,
          onSelect: () => setAccountFor(c),
        });
      }
      if (a && !self && a.status !== 'disabled') {
        items.push(
          a.username
            ? {
                label: 'Yeni şifre belirle',
                icon: <KeyRound className="size-4 text-muted" aria-hidden />,
                onSelect: () => setPasswordFor(a),
              }
            : {
                label:
                  a.status === 'invited' ? 'Yeni davet bağlantısı' : 'Şifre sıfırlama bağlantısı',
                icon: <Link2 className="size-4 text-muted" aria-hidden />,
                onSelect: () => void issueLink(a),
              },
        );
      }
      if (a && !self && a.status === 'disabled') {
        items.push({
          label: 'Girişi yeniden aç',
          icon: <UserCheck className="size-4 text-muted" aria-hidden />,
          onSelect: () => void reactivate(p, 'account'),
        });
      }
      if (c) {
        items.push({
          label: c.hasPin ? 'PIN kodunu değiştir' : 'PIN kodu belirle',
          icon: <KeyRound className="size-4 text-muted" aria-hidden />,
          onSelect: () => setPinFor(c),
        });
      }
      if (!self) {
        items.push('separator', {
          label: 'Pasife al (ayrıldı)',
          danger: true,
          icon: <UserMinus className="size-4" aria-hidden />,
          onSelect: () => setLeaving(p),
        });
      }
    } else {
      items.push({
        label: 'Yeniden etkinleştir',
        icon: <UserCheck className="size-4 text-muted" aria-hidden />,
        onSelect: () => void reactivate(p),
      });
    }
    return items;
  };

  const ready = Boolean(directory.data && roles.data);
  const filtered = Boolean(search) || quick !== 'all' || state !== 'active';

  return (
    <div className="rounded-card-lg border border-border bg-surface shadow-card">
      <div className="grid gap-3 border-b border-border p-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
        <FilterStat
          label="Aktif personel"
          value={ready ? counts.all : null}
          hint={ready ? `${counts.inactive} pasif · ${counts.invited} davet bekliyor` : undefined}
          icon={Users}
          active={quick === 'all' && state === 'active'}
          onClick={() => {
            setQuick('all');
            setState('active');
          }}
        />
        <FilterStat
          label="Yönetim paneli"
          value={ready ? counts.management : null}
          hint="Müdür, kasiyer ve diğer roller"
          icon={LayoutDashboard}
          active={quick === 'management'}
          onClick={() => pickQuick('management')}
        />
        <FilterStat
          label="Garson ekranı"
          value={ready ? counts.waiter : null}
          hint="Yalnızca garson ekranını açar"
          icon={ConciergeBell}
          tone="info"
          active={quick === 'waiter'}
          onClick={() => pickQuick('waiter')}
        />
        <FilterStat
          label="Mutfak ekranı"
          value={ready ? counts.kitchen : null}
          hint="Yalnızca mutfak ekranını açar"
          icon={ChefHat}
          tone="success"
          active={quick === 'kitchen'}
          onClick={() => pickQuick('kitchen')}
        />
        <FilterStat
          label="Girişi olmayan"
          value={ready ? counts.nologin : null}
          hint={manage ? 'Satırdan tek tıkla giriş verin' : 'Yalnızca personel kartı'}
          icon={UserRoundX}
          tone="warning"
          active={quick === 'nologin'}
          onClick={() => pickQuick('nologin')}
        />
      </div>

      <FilterBar
        actions={
          manage ? (
            <DropdownMenu
              label="Personel ekle"
              trigger={
                <span className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground shadow-card hover:bg-primary/90">
                  <Plus className="size-4" aria-hidden />
                  Personel ekle
                </span>
              }
              items={[
                {
                  label: 'Kullanıcı adıyla',
                  icon: <AtSign className="size-4 text-muted" aria-hidden />,
                  onSelect: () => setAdding('profile'),
                },
                {
                  label: 'E-postayla davet',
                  icon: <Mail className="size-4 text-muted" aria-hidden />,
                  onSelect: () => setAdding('invite'),
                },
                {
                  label: 'Girişsiz kart',
                  icon: <IdCard className="size-4 text-muted" aria-hidden />,
                  onSelect: () => setCard({ employee: null }),
                  disabled: branches.length === 0,
                },
              ]}
            />
          ) : null
        }
      >
        <SearchInput value={search} onChange={setSearch} label="Personel ara" />
        <Segmented
          label="Durum filtresi"
          value={state}
          onChange={setState}
          options={[
            { value: 'active', label: 'Aktif' },
            { value: 'invited', label: `Davet (${counts.invited})` },
            { value: 'inactive', label: `Pasif (${counts.inactive})` },
            { value: 'all', label: 'Tümü' },
          ]}
        />
      </FilterBar>

      {directory.error ? (
        <ErrorState message={directory.error.message} onRetry={reload} />
      ) : !ready ? (
        <div className="px-6 py-4">
          <LoadingRows />
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={Users}
          title={filtered ? 'Bu filtreyle eşleşen personel yok' : 'Henüz personel yok'}
          description={
            filtered
              ? 'Farklı bir ad deneyin ya da üstteki filtreyi kaldırın.'
              : 'Personel ekleyin: kullanıcı adı ve şifreyle giriş verebilir, e-postayla davet edebilir ya da yalnızca vardiya ve PIN için kart açabilirsiniz.'
          }
          action={
            manage && !filtered ? (
              <Button
                icon={<Plus className="size-4" aria-hidden />}
                onClick={() => setAdding('profile')}
              >
                İlk personeli ekle
              </Button>
            ) : undefined
          }
        />
      ) : (
        <DataTable
          caption="Personel listesi"
          columns={columns}
          rows={rows}
          rowKey={(p) => p.entry.id}
          onRowClick={
            manage
              ? (p) => {
                  const a = p.entry.account;
                  if (p.entry.employee || !a || a.id === me.user.id) openCard(p);
                  else setRolesFor(a);
                }
              : undefined
          }
          rowActions={
            manage
              ? (p) => (
                  <DropdownMenu
                    label={`${p.name} için işlemler`}
                    trigger={
                      <span className="inline-grid size-9 place-items-center rounded-lg text-muted hover:bg-surface-muted hover:text-foreground">
                        <MoreHorizontal className="size-4" aria-hidden />
                      </span>
                    }
                    items={actionsFor(p)}
                  />
                )
              : undefined
          }
        />
      )}

      {adding === 'profile' || accountFor ? (
        <StaffProfileModal
          roles={roles.data ?? []}
          employee={accountFor}
          onClose={() => {
            setAdding(null);
            setAccountFor(null);
          }}
          onCreated={reload}
        />
      ) : null}
      {adding === 'invite' ? (
        <InviteModal
          roles={roles.data ?? []}
          onClose={() => setAdding(null)}
          onInvited={async (res) => {
            setAdding(null);
            setLink({ title: `${res.user.fullName} davet edildi`, link: res.invitation });
            await reload();
          }}
        />
      ) : null}
      {card ? (
        <EmployeeDrawer
          employee={card.employee}
          prefill={card.prefill}
          onClose={() => setCard(null)}
          onSaved={async (msg) => {
            setCard(null);
            toast.success(msg);
            await reload();
          }}
        />
      ) : null}
      {rolesFor ? (
        <RolesModal
          user={rolesFor}
          roles={roles.data ?? []}
          onClose={() => setRolesFor(null)}
          onSaved={async () => {
            setRolesFor(null);
            toast.success(
              'Görev güncellendi. Değişiklik kişinin bir sonraki isteğinde geçerli olur.',
            );
            await reload();
          }}
        />
      ) : null}
      {passwordFor ? (
        <SetPasswordModal user={passwordFor} onClose={() => setPasswordFor(null)} />
      ) : null}
      <PinModal
        employee={pinFor}
        onClose={() => setPinFor(null)}
        onSaved={async () => {
          setPinFor(null);
          toast.success('PIN kodu kaydedildi.');
          await reload();
        }}
      />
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
        open={Boolean(leaving)}
        onClose={() => setLeaving(null)}
        onConfirm={() => leaving && void deactivate(leaving)}
        loading={busy}
        title="Personel pasife alınsın mı?"
        confirmLabel="Pasife al"
        description={
          leaving
            ? `${leaving.name} bugünden itibaren pasif olur: ${[
                leaving.entry.employee ? 'PIN kodu silinir' : null,
                leaving.entry.account ? 'girişi kapatılır ve açık oturumları sonlanır' : null,
              ]
                .filter(Boolean)
                .join(
                  ', ',
                )}. Geçmiş vardiya ve işlem kayıtları korunur; daha sonra yeniden etkinleştirilebilir.`
            : undefined
        }
      />
    </div>
  );
}

function PinModal({
  employee,
  onClose,
  onSaved,
}: {
  employee: StaffDirectoryEntry['employee'];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const valid = /^\d{4,6}$/.test(pin);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return setError('PIN 4-6 haneli rakamlardan oluşmalı.');
    if (pin !== confirm) return setError('PIN kodları eşleşmiyor.');
    setSaving(true);
    try {
      await api(`/employees/${employee!.id}/pin`, { method: 'PUT', body: { pin } });
      setPin('');
      setConfirm('');
      setError(null);
      await onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      open={Boolean(employee)}
      onClose={onClose}
      size="sm"
      title="PIN kodu"
      description={
        employee
          ? `${employee.firstName} ${employee.lastName} ortak kasa ve mutfak ekranlarında bu kodla kendini seçer.`
          : undefined
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <FormField
          label="Yeni PIN"
          hint="4-6 haneli; doğum tarihi gibi tahmin edilebilir kodlardan kaçının."
          error={error}
        >
          <Input
            inputMode="numeric"
            autoComplete="off"
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            className="font-mono tracking-[0.4em]"
          />
        </FormField>
        <FormField label="PIN tekrar">
          <Input
            inputMode="numeric"
            autoComplete="off"
            maxLength={6}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value.replace(/\D/g, ''))}
            className="font-mono tracking-[0.4em]"
          />
        </FormField>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Vazgeç
          </Button>
          <Button type="submit" loading={saving}>
            Kaydet
          </Button>
        </div>
      </form>
    </Modal>
  );
}
