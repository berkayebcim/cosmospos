'use client';

import { LayoutGrid, List, Move, Pencil, Plus, Trash2, Users } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { DiningAreaView, FloorPlan, TableView } from '@cosmospos/types';
import { diningAreaSchema } from '@cosmospos/validation';
import { useBranches } from '../../../../components/shell/branch-context';
import { useSession } from '../../../../components/session/session-provider';
import { FloorPlanCanvas, type Placement } from '../../../../components/tables/floor-plan';
import { TableDrawer } from '../../../../components/tables/table-drawer';
import { Alert } from '../../../../components/ui/alert';
import { Badge } from '../../../../components/ui/badge';
import { Button } from '../../../../components/ui/button';
import { Segmented } from '../../../../components/ui/data';
import { FormField, Input, Select } from '../../../../components/ui/form';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  Skeleton,
  PageHeader,
  StatCard,
} from '../../../../components/ui/layout';
import { ConfirmDialog, IconButton, Modal, useToast } from '../../../../components/ui/overlay';
import { api } from '../../../../lib/auth-client';
import { TABLE_STATUS_LABELS, TABLE_STATUS_TONES } from '../../../../lib/menu-labels';
import { errorMessage, fieldErrors, useApi } from '../../../../lib/use-api';

const NO_AREA = 'none';

function AreaModal({
  branchId,
  area,
  onClose,
  onSaved,
}: {
  branchId: string;
  area: DiningAreaView | null;
  onClose: () => void;
  onSaved: (message: string, id?: string) => Promise<void>;
}) {
  const [name, setName] = useState(area?.name ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const parsed = diningAreaSchema.safeParse({ name, isActive: area?.isActive ?? true });
    if (!parsed.success) {
      setError('Bölüm adı gerekli (en fazla 80 karakter).');
      return;
    }
    setBusy(true);
    try {
      const saved = await api<{ id: string }>(
        area ? `/branches/${branchId}/areas/${area.id}` : `/branches/${branchId}/areas`,
        { method: area ? 'PATCH' : 'POST', body: parsed.data },
      );
      await onSaved(area ? 'Bölüm güncellendi.' : 'Bölüm eklendi.', saved.id);
    } catch (err) {
      setError(fieldErrors(err).name ?? errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={area ? 'Bölümü düzenle' : 'Yeni bölüm'}
      description="Salon, bahçe, teras gibi oturma alanları."
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Vazgeç
          </Button>
          <Button type="submit" form="area-form" loading={busy}>
            Kaydet
          </Button>
        </div>
      }
    >
      <form id="area-form" onSubmit={submit} noValidate>
        <FormField label="Bölüm adı" required error={error}>
          <Input value={name} maxLength={80} autoFocus onChange={(e) => setName(e.target.value)} />
        </FormField>
      </form>
    </Modal>
  );
}

export default function TablesPage() {
  const { can } = useSession();
  const { branches, selected, select } = useBranches();
  const toast = useToast();
  const branchId = selected !== 'all' ? selected : (branches[0]?.id ?? null);
  const plan = useApi<FloorPlan>(
    can('table.view') && branchId ? `/branches/${branchId}/floor-plan` : null,
  );

  const [areaKey, setAreaKey] = useState<string>(NO_AREA);
  const [view, setView] = useState<'plan' | 'list'>('plan');
  const [editing, setEditing] = useState(false);
  const [positions, setPositions] = useState<Record<string, Placement>>({});
  const [savingLayout, setSavingLayout] = useState(false);
  const [drawer, setDrawer] = useState<{ table: TableView | null } | null>(null);
  const [areaModal, setAreaModal] = useState<{ area: DiningAreaView | null } | null>(null);
  const [deleteArea, setDeleteArea] = useState<DiningAreaView | null>(null);
  const [busy, setBusy] = useState(false);

  const areas = plan.data?.areas ?? [];
  const tables = plan.data?.tables ?? [];

  // Default to the first area once loaded; fall back when the area disappears.
  useEffect(() => {
    if (!plan.data) return;
    const exists = areaKey === NO_AREA || plan.data.areas.some((a) => a.id === areaKey);
    const hasUnassigned = plan.data.tables.some((t) => t.areaId === null);
    if (!exists || (areaKey === NO_AREA && !hasUnassigned && plan.data.areas.length > 0)) {
      setAreaKey(plan.data.areas[0]?.id ?? NO_AREA);
    }
  }, [plan.data, areaKey]);

  useEffect(() => {
    setEditing(false);
    setPositions({});
  }, [branchId]);

  const areaId = areaKey === NO_AREA ? null : areaKey;
  const visible = useMemo(() => tables.filter((t) => t.areaId === areaId), [tables, areaId]);
  const unassigned = tables.filter((t) => t.areaId === null).length;
  const stats = useMemo(() => {
    const active = tables.filter((t) => t.isActive);
    return {
      total: active.length,
      seats: active.reduce((s, t) => s + t.capacity, 0),
      free: active.filter((t) => t.status === 'available').length,
      busy: active.filter((t) => t.status !== 'available' && t.status !== 'check_closed').length,
    };
  }, [tables]);

  if (!can('table.view')) return <ForbiddenState />;
  const canManage = branchId ? can('table.manage', branchId) : false;
  const canQr = branchId ? can('qr.manage', branchId) : false;
  const dirty = Object.keys(positions).length > 0;

  async function saved(message: string) {
    toast.success(message);
    setDrawer(null);
    await plan.reload();
  }

  async function saveLayout() {
    if (!branchId || !dirty) {
      setEditing(false);
      return;
    }
    setSavingLayout(true);
    try {
      await api(`/branches/${branchId}/tables/layout`, {
        method: 'PUT',
        body: { tables: Object.entries(positions).map(([id, p]) => ({ id, ...p })) },
      });
      await plan.reload();
      setPositions({});
      setEditing(false);
      toast.success('Masa yerleşimi kaydedildi.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSavingLayout(false);
    }
  }

  async function removeArea() {
    if (!branchId || !deleteArea) return;
    setBusy(true);
    try {
      await api(`/branches/${branchId}/areas/${deleteArea.id}`, { method: 'DELETE' });
      setDeleteArea(null);
      toast.success('Bölüm silindi; masaları bölümsüz olarak kaldı.');
      await plan.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const currentArea = areas.find((a) => a.id === areaId) ?? null;
  const areaTabs = [
    ...areas.map((a) => ({
      key: a.id,
      label: a.name,
      count: tables.filter((t) => t.areaId === a.id).length,
    })),
    ...(unassigned > 0 || areas.length === 0
      ? [{ key: NO_AREA, label: 'Bölümsüz', count: unassigned }]
      : []),
  ];

  return (
    <>
      <PageHeader
        title="Masalar"
        description="Şubenin oturma planı, masa durumları ve QR kodları."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {branches.length > 1 ? (
              <Select
                aria-label="Şube"
                value={branchId ?? ''}
                onChange={(e) => select(e.target.value)}
                className="w-52"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            ) : null}
            {canManage && plan.data ? (
              <Button
                icon={<Plus className="size-4" aria-hidden />}
                onClick={() => setDrawer({ table: null })}
              >
                Masa ekle
              </Button>
            ) : null}
          </div>
        }
      />

      {!branchId ? (
        <div className="rounded-card-lg border border-border bg-surface">
          <EmptyState
            icon={LayoutGrid}
            title="Şube yok"
            description="Masa eklemek için önce bir şube oluşturun."
          />
        </div>
      ) : plan.error ? (
        <div className="rounded-card-lg border border-border bg-surface">
          <ErrorState message={plan.error.message} onRetry={plan.reload} />
        </div>
      ) : !plan.data ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-24" />
            ))}
          </div>
          <Skeleton className="aspect-[3/2] w-full" />
        </div>
      ) : tables.length === 0 && areas.length === 0 ? (
        <div className="rounded-card-lg border border-border bg-surface">
          <EmptyState
            icon={LayoutGrid}
            title="Henüz masa yok"
            description="Önce salon, bahçe gibi bölümleri tanımlayın, sonra masaları ekleyin. Her masa otomatik olarak kendi QR kodunu alır."
            action={
              canManage ? (
                <div className="flex flex-wrap justify-center gap-2">
                  <Button variant="secondary" onClick={() => setAreaModal({ area: null })}>
                    Bölüm ekle
                  </Button>
                  <Button onClick={() => setDrawer({ table: null })}>Masa ekle</Button>
                </div>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard label="Aktif masa" value={String(stats.total)} />
            <StatCard label="Toplam kapasite" value={`${stats.seats} kişi`} />
            <StatCard label="Boş masa" value={String(stats.free)} />
            <StatCard label="Dolu masa" value={String(stats.busy)} />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div role="tablist" aria-label="Bölümler" className="flex flex-wrap gap-1.5">
              {areaTabs.map((tab) => (
                <button
                  key={tab.key}
                  role="tab"
                  type="button"
                  aria-selected={areaKey === tab.key}
                  disabled={editing && dirty}
                  onClick={() => setAreaKey(tab.key)}
                  className={`inline-flex h-9 cursor-pointer items-center gap-2 rounded-full border px-3.5 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
                    areaKey === tab.key
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-surface text-foreground hover:bg-surface-muted'
                  }`}
                >
                  {tab.label}
                  <span
                    className={`rounded-full px-1.5 text-xs tabular-nums ${
                      areaKey === tab.key ? 'bg-white/20' : 'bg-surface-muted text-muted'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              ))}
              {canManage ? (
                <button
                  type="button"
                  onClick={() => setAreaModal({ area: null })}
                  className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-dashed border-border px-3.5 text-sm font-medium text-muted transition hover:border-primary hover:text-primary"
                >
                  <Plus className="size-4" aria-hidden />
                  Bölüm
                </button>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {currentArea && canManage && !editing ? (
                <>
                  <IconButton
                    label={`${currentArea.name} bölümünü düzenle`}
                    onClick={() => setAreaModal({ area: currentArea })}
                  >
                    <Pencil className="size-4" aria-hidden />
                  </IconButton>
                  <IconButton
                    label={`${currentArea.name} bölümünü sil`}
                    onClick={() => setDeleteArea(currentArea)}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </IconButton>
                </>
              ) : null}
              {!editing ? (
                <Segmented
                  label="Görünüm"
                  value={view}
                  onChange={setView}
                  options={[
                    { value: 'plan', label: 'Plan' },
                    { value: 'list', label: 'Liste' },
                  ]}
                />
              ) : null}
              {canManage && view === 'plan' && visible.length > 0 ? (
                editing ? (
                  <>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setPositions({});
                        setEditing(false);
                      }}
                      disabled={savingLayout}
                    >
                      Vazgeç
                    </Button>
                    <Button onClick={() => void saveLayout()} loading={savingLayout}>
                      Yerleşimi kaydet
                    </Button>
                  </>
                ) : (
                  <Button
                    variant="secondary"
                    icon={<Move className="size-4" aria-hidden />}
                    onClick={() => setEditing(true)}
                  >
                    Yerleşimi düzenle
                  </Button>
                )
              ) : null}
            </div>
          </div>

          {editing ? (
            <Alert tone="info">
              Masaları sürükleyerek veya seçip ok tuşlarıyla taşıyın. Masalar üst üste gelemez.
            </Alert>
          ) : null}

          {visible.length === 0 ? (
            <div className="rounded-card-lg border border-border bg-surface">
              <EmptyState
                icon={LayoutGrid}
                title="Bu bölümde masa yok"
                action={
                  canManage ? (
                    <Button onClick={() => setDrawer({ table: null })}>Masa ekle</Button>
                  ) : undefined
                }
              />
            </div>
          ) : view === 'plan' ? (
            <div className="overflow-x-auto">
              <div className="min-w-[640px]">
                <FloorPlanCanvas
                  tables={visible}
                  editing={editing}
                  positions={positions}
                  onMove={(id, p) => setPositions((prev) => ({ ...prev, [id]: p }))}
                  onOpen={(t) => !editing && setDrawer({ table: t })}
                />
              </div>
            </div>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {visible.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => setDrawer({ table: t })}
                    className="flex w-full cursor-pointer items-center gap-4 rounded-card border border-border bg-surface p-4 text-left transition hover:border-primary/40 hover:shadow-sm"
                  >
                    <span
                      className={`flex size-12 shrink-0 items-center justify-center border-2 text-lg font-bold tabular-nums ${
                        t.shape === 'round' ? 'rounded-full' : 'rounded-xl'
                      } ${TABLE_STATUS_TONES[t.status]}`}
                    >
                      {t.number}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {t.name ?? `Masa ${t.number}`}
                      </span>
                      <span className="mt-0.5 flex items-center gap-1 text-sm text-muted">
                        <Users className="size-3.5" aria-hidden /> {t.capacity} kişilik
                      </span>
                    </span>
                    {t.isActive ? (
                      <Badge tone={t.status === 'available' ? 'success' : 'warning'}>
                        {TABLE_STATUS_LABELS[t.status]}
                      </Badge>
                    ) : (
                      <Badge tone="neutral">Pasif</Badge>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}

          <ul
            className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted"
            aria-label="Durum renkleri"
          >
            {Object.entries(TABLE_STATUS_LABELS).map(([k, label]) => (
              <li key={k} className="inline-flex items-center gap-1.5">
                <span className={`size-3 rounded border-2 ${TABLE_STATUS_TONES[k]}`} aria-hidden />
                {label}
              </li>
            ))}
            <li className="inline-flex items-center gap-1.5">
              <List className="size-3" aria-hidden /> Durumlar siparişlerle otomatik güncellenir
            </li>
          </ul>
        </div>
      )}

      {drawer && branchId ? (
        <TableDrawer
          branchId={branchId}
          table={drawer.table}
          tables={tables}
          areas={areas}
          defaultAreaId={areaId}
          canManage={canManage}
          canQr={canQr}
          onClose={() => setDrawer(null)}
          onSaved={saved}
        />
      ) : null}
      {areaModal && branchId ? (
        <AreaModal
          branchId={branchId}
          area={areaModal.area}
          onClose={() => setAreaModal(null)}
          onSaved={async (message, id) => {
            toast.success(message);
            setAreaModal(null);
            await plan.reload();
            if (id) setAreaKey(id);
          }}
        />
      ) : null}
      <ConfirmDialog
        open={deleteArea !== null}
        onClose={() => setDeleteArea(null)}
        onConfirm={() => void removeArea()}
        title={`${deleteArea?.name ?? ''} bölümü silinsin mi?`}
        description="Bölümdeki masalar silinmez; bölümsüz olarak kalır."
        confirmLabel="Sil"
        tone="danger"
        loading={busy}
      />
    </>
  );
}
