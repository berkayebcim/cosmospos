'use client';

import {
  AtSign,
  KeyRound,
  MoreHorizontal,
  Pencil,
  Phone,
  Plus,
  UserCheck,
  UserMinus,
  UserPlus,
  UserRoundX,
  Users,
} from 'lucide-react';
import { useCallback, useState } from 'react';
import type { EmployeeSummary, EmployeeView, Paginated, RoleView } from '@cosmospos/types';
import { useBranches } from '../../../../components/shell/branch-context';
import { useSession } from '../../../../components/session/session-provider';
import { FilterStat } from '../../../../components/staff/filter-stat';
import { StaffProfileModal } from '../../../../components/staff/staff-profile-modal';
import { Badge, StatusPill } from '../../../../components/ui/badge';
import { Button } from '../../../../components/ui/button';
import {
  DataTable,
  FilterBar,
  Pagination,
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
import { formatDate } from '../../../../lib/format';
import { errorMessage, qs, useApi } from '../../../../lib/use-api';
import { EmployeeDrawer } from './employee-drawer';
import { todayIn } from '../../../../lib/business-date';

type ActiveFilter = 'true' | 'false' | 'all';
/** Quick filters from the counts above the list. */
type Quick = 'all' | 'with' | 'without' | 'pin';

export default function EmployeesPage() {
  const { can } = useSession();
  const { selected, branches } = useBranches();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [active, setActive] = useState<ActiveFilter>('true');
  const [page, setPage] = useState(1);
  const [quick, setQuick] = useState<Quick>('all');
  const [accountFor, setAccountFor] = useState<EmployeeView | null>(null);
  const [editing, setEditing] = useState<EmployeeView | 'new' | null>(null);
  const [pinFor, setPinFor] = useState<EmployeeView | null>(null);
  const [terminate, setTerminate] = useState<EmployeeView | null>(null);
  const [busy, setBusy] = useState(false);

  const path = can('employee.view')
    ? `/employees${qs({
        page,
        pageSize: 25,
        search,
        active: active === 'all' ? undefined : active,
        branchId: selected === 'all' ? undefined : selected,
        account: quick === 'with' || quick === 'without' ? quick : undefined,
        pin: quick === 'pin' ? 'with' : undefined,
      })}`
    : null;
  const list = useApi<Paginated<EmployeeView>>(path);
  const summary = useApi<EmployeeSummary>(
    can('employee.view')
      ? `/employees/summary${qs({ branchId: selected === 'all' ? undefined : selected })}`
      : null,
  );
  const manage = can('employee.manage');
  const roles = useApi<RoleView[]>(manage ? '/roles' : null);
  const reloadAll = async () => {
    await Promise.all([list.reload(), summary.reload()]);
  };
  const pickQuick = (q: Quick) => {
    setQuick((cur) => (cur === q ? 'all' : q));
    // Account and PIN counts are about active cards.
    if (q !== 'all') setActive('true');
    setPage(1);
  };

  const onSearch = useCallback((v: string) => {
    setSearch(v);
    setPage(1);
  }, []);

  if (!can('employee.view')) return <ForbiddenState />;

  const setActiveState = async (e: EmployeeView, isActive: boolean) => {
    setBusy(true);
    try {
      await api(`/employees/${e.id}`, {
        method: 'PATCH',
        body: isActive ? { isActive: true } : { terminatedAt: todayIn() },
      });
      toast.success(
        isActive
          ? 'Personel yeniden etkinleştirildi.'
          : 'Personel pasife alındı; PIN kodu silindi.',
      );
      setTerminate(null);
      await reloadAll();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<EmployeeView>[] = [
    {
      key: 'name',
      header: 'Çalışan',
      cell: (e) => (
        <span className="flex items-center gap-3">
          <Avatar name={`${e.firstName} ${e.lastName}`} />
          <span className="min-w-0">
            <span className="block truncate font-medium text-foreground">
              {e.firstName} {e.lastName}
            </span>
            <span className="block truncate text-xs text-muted">
              {e.position ?? 'Görev belirtilmedi'}
              <span className="sm:hidden"> · {e.branch.name}</span>
            </span>
          </span>
        </span>
      ),
    },
    { key: 'branch', header: 'Şube', cell: (e) => e.branch.name, hideOnMobile: true },
    {
      key: 'phone',
      header: 'Telefon',
      cell: (e) =>
        e.phone ? (
          <a
            href={`tel:${e.phone.replace(/\s/g, '')}`}
            onClick={(ev) => ev.stopPropagation()}
            className="inline-flex items-center gap-1.5 text-sm hover:text-primary"
          >
            <Phone className="size-3.5 text-muted" aria-hidden />
            {e.phone}
          </a>
        ) : (
          <span className="text-muted">—</span>
        ),
      hideOnMobile: true,
    },
    {
      key: 'account',
      header: 'Giriş hesabı',
      cell: (e) =>
        e.user ? (
          <span className="flex min-w-0 items-center gap-1.5 text-sm">
            <AtSign className="size-3.5 shrink-0 text-muted" aria-hidden />
            <span className="truncate">{e.user.username ?? e.user.email}</span>
            {e.user.status === 'disabled' ? <Badge tone="danger">Kapalı</Badge> : null}
            {e.user.status === 'invited' ? <Badge tone="warning">Davet</Badge> : null}
          </span>
        ) : manage && e.isActive ? (
          <Button
            size="sm"
            variant="secondary"
            icon={<UserPlus className="size-3.5" aria-hidden />}
            onClick={(ev) => {
              ev.stopPropagation();
              setAccountFor(e);
            }}
          >
            Hesap oluştur
          </Button>
        ) : (
          <span className="text-muted">Yok</span>
        ),
    },
    {
      key: 'pin',
      header: 'PIN',
      cell: (e) =>
        e.hasPin ? (
          <span className="inline-flex items-center gap-1.5 text-sm">
            <KeyRound className="size-3.5 text-success" aria-hidden />
            Tanımlı
          </span>
        ) : (
          <span className="text-muted">Yok</span>
        ),
    },
    {
      key: 'status',
      header: 'Durum',
      cell: (e) =>
        e.isActive ? (
          <StatusPill status="active" />
        ) : (
          <StatusPill
            status="inactive"
            label={e.terminatedAt ? `Ayrıldı · ${formatDate(e.terminatedAt)}` : 'Pasif'}
          />
        ),
    },
  ];

  return (
    <div className="rounded-card-lg border border-border bg-surface shadow-card">
      <div className="grid gap-3 border-b border-border p-4 sm:grid-cols-2 xl:grid-cols-4">
        <FilterStat
          label="Aktif personel"
          value={summary.data?.active ?? null}
          hint={summary.data ? `${summary.data.inactive} pasif kart` : undefined}
          icon={Users}
          active={quick === 'all' && active === 'true'}
          onClick={() => {
            setQuick('all');
            setActive('true');
            setPage(1);
          }}
        />
        <FilterStat
          label="Giriş hesabı olan"
          value={summary.data?.withAccount ?? null}
          hint="Kullanıcı adı veya e-postayla girer"
          icon={AtSign}
          tone="success"
          active={quick === 'with'}
          onClick={() => pickQuick('with')}
        />
        <FilterStat
          label="Hesabı olmayan"
          value={summary.data?.withoutAccount ?? null}
          hint={manage ? 'Listeden tek tıkla hesap açın' : undefined}
          icon={UserRoundX}
          tone="warning"
          active={quick === 'without'}
          onClick={() => pickQuick('without')}
        />
        <FilterStat
          label="PIN tanımlı"
          value={summary.data?.withPin ?? null}
          hint="Ortak kasa ve mutfakta hızlı geçiş"
          icon={KeyRound}
          tone="info"
          active={quick === 'pin'}
          onClick={() => pickQuick('pin')}
        />
      </div>
      <FilterBar
        actions={
          manage ? (
            <Button
              icon={<Plus className="size-4" aria-hidden />}
              onClick={() => setEditing('new')}
              disabled={branches.length === 0}
            >
              Personel ekle
            </Button>
          ) : null
        }
      >
        <SearchInput value={search} onChange={onSearch} label="Personel ara" />
        <Segmented
          label="Durum filtresi"
          value={active}
          onChange={(v) => {
            setActive(v);
            setPage(1);
          }}
          options={[
            { value: 'true', label: 'Aktif' },
            { value: 'false', label: 'Pasif' },
            { value: 'all', label: 'Tümü' },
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
          icon={Users}
          title={
            search || quick !== 'all'
              ? 'Bu filtreyle eşleşen personel yok'
              : 'Henüz personel kartı yok'
          }
          description={
            search || quick !== 'all'
              ? 'Farklı bir ad deneyin ya da üstteki filtreyi kaldırın.'
              : 'Personel kartları vardiya planlamada, PIN ile hızlı geçişte ve raporlarda kullanılır.'
          }
          action={
            manage && !search && quick === 'all' ? (
              <Button
                icon={<Plus className="size-4" aria-hidden />}
                onClick={() => setEditing('new')}
              >
                İlk personeli ekle
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <DataTable
            caption="Personel listesi"
            columns={columns}
            rows={list.data.items}
            rowKey={(e) => e.id}
            onRowClick={manage ? (e) => setEditing(e) : undefined}
            rowActions={
              manage
                ? (e) => (
                    <DropdownMenu
                      label={`${e.firstName} ${e.lastName} için işlemler`}
                      trigger={
                        <span className="inline-grid size-9 place-items-center rounded-lg text-muted hover:bg-surface-muted hover:text-foreground">
                          <MoreHorizontal className="size-4" aria-hidden />
                        </span>
                      }
                      items={[
                        {
                          label: 'Düzenle',
                          icon: <Pencil className="size-4 text-muted" aria-hidden />,
                          onSelect: () => setEditing(e),
                        },
                        ...(e.isActive && !e.user
                          ? [
                              {
                                label: 'Giriş hesabı oluştur',
                                icon: <UserPlus className="size-4 text-muted" aria-hidden />,
                                onSelect: () => setAccountFor(e),
                              },
                            ]
                          : []),
                        ...(e.isActive
                          ? [
                              {
                                label: e.hasPin ? 'PIN kodunu değiştir' : 'PIN kodu belirle',
                                icon: <KeyRound className="size-4 text-muted" aria-hidden />,
                                onSelect: () => setPinFor(e),
                              },
                              'separator' as const,
                              {
                                label: 'Pasife al (işten ayrıldı)',
                                danger: true,
                                icon: <UserMinus className="size-4" aria-hidden />,
                                onSelect: () => setTerminate(e),
                              },
                            ]
                          : [
                              {
                                label: 'Yeniden etkinleştir',
                                icon: <UserCheck className="size-4 text-muted" aria-hidden />,
                                onSelect: () => void setActiveState(e, true),
                              },
                            ]),
                      ]}
                    />
                  )
                : undefined
            }
          />
          <Pagination
            page={list.data.page}
            pageSize={list.data.pageSize}
            total={list.data.total}
            onPage={setPage}
          />
        </>
      )}

      {editing ? (
        <EmployeeDrawer
          employee={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async (msg) => {
            setEditing(null);
            toast.success(msg);
            await reloadAll();
          }}
        />
      ) : null}

      {accountFor ? (
        <StaffProfileModal
          roles={roles.data ?? []}
          employee={accountFor}
          onClose={() => setAccountFor(null)}
          onCreated={reloadAll}
        />
      ) : null}

      <PinModal
        employee={pinFor}
        onClose={() => setPinFor(null)}
        onSaved={async () => {
          setPinFor(null);
          toast.success('PIN kodu kaydedildi.');
          await reloadAll();
        }}
      />

      <ConfirmDialog
        open={Boolean(terminate)}
        onClose={() => setTerminate(null)}
        onConfirm={() => terminate && void setActiveState(terminate, false)}
        loading={busy}
        title="Personel pasife alınsın mı?"
        confirmLabel="Pasife al"
        description={
          terminate
            ? `${terminate.firstName} ${terminate.lastName} bugünden itibaren pasif olur ve PIN kodu silinir. Geçmiş vardiya kayıtları korunur; kart daha sonra yeniden etkinleştirilebilir.`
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
  employee: EmployeeView | null;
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
