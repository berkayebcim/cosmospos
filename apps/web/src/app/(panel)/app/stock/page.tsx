'use client';

import {
  AlertTriangle,
  ArrowLeftRight,
  Boxes,
  ClipboardList,
  History,
  MoreHorizontal,
  PackageMinus,
  PackagePlus,
  Pencil,
  Plus,
  Scale,
  SlidersHorizontal,
  Truck,
} from 'lucide-react';
import { useState } from 'react';
import type {
  BranchStock,
  BranchStockRow,
  InventoryItemView,
  Paginated,
  StockMovementType,
  StockMovementView,
  SupplierBalanceRow,
  SupplierView,
} from '@cosmospos/types';
import { ItemDrawer, SupplierDrawer } from '../../../../components/stock/catalog-drawers';
import { SupplierLedgerDrawer } from '../../../../components/stock/supplier-ledger-drawer';
import { MovementDialog, type MovementKind } from '../../../../components/stock/movement-dialog';
import { useBranches } from '../../../../components/shell/branch-context';
import { useSession } from '../../../../components/session/session-provider';
import { Badge } from '../../../../components/ui/badge';
import { Button } from '../../../../components/ui/button';
import { DataTable, Pagination, SearchInput, Segmented } from '../../../../components/ui/data';
import { Input, Select } from '../../../../components/ui/form';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingRows,
  PageHeader,
  StatCard,
} from '../../../../components/ui/layout';
import { DropdownMenu, Modal, useToast } from '../../../../components/ui/overlay';
import { api } from '../../../../lib/auth-client';
import { formatMoney } from '../../../../lib/money';
import {
  DEDUCTION_LABELS,
  formatQty,
  LEVEL_LABELS,
  LEVEL_TONES,
  MOVEMENT_LABELS,
  parseQty,
  qtyToInput,
  UNIT_LABELS,
} from '../../../../lib/stock';
import { errorMessage, qs, useApi } from '../../../../lib/use-api';

type Tab = 'stock' | 'movements' | 'items' | 'suppliers';

export default function StockPage() {
  const { can } = useSession();
  const toast = useToast();
  const { branches, selected, select } = useBranches();
  const branchId = selected !== 'all' ? selected : (branches[0]?.id ?? null);
  const [tab, setTab] = useState<Tab>('stock');
  const [filter, setFilter] = useState<'all' | 'low' | 'out'>('all');
  const [search, setSearch] = useState('');
  const [movement, setMovement] = useState<{ row: BranchStockRow; kind: MovementKind } | null>(
    null,
  );
  const [minRow, setMinRow] = useState<BranchStockRow | null>(null);
  const [minValue, setMinValue] = useState('');
  const [itemDrawer, setItemDrawer] = useState<{ item: InventoryItemView | null } | null>(null);
  const [supplierDrawer, setSupplierDrawer] = useState<{ supplier: SupplierView | null } | null>(
    null,
  );
  const [ledgerFor, setLedgerFor] = useState<string | null>(null);
  const [mvType, setMvType] = useState<StockMovementType | ''>('');
  const [mvPage, setMvPage] = useState(1);

  const canView = can('stock.view');
  const manage = Boolean(branchId && can('stock.manage', branchId));
  const manageCards = can('stock.manage', null);
  const manageSuppliers = can('supplier.manage', null);

  const stock = useApi<BranchStock>(
    canView && branchId && tab === 'stock'
      ? `/branches/${branchId}/stock${qs({ filter, search: search || undefined })}`
      : null,
  );
  const movements = useApi<Paginated<StockMovementView>>(
    canView && branchId && tab === 'movements'
      ? `/branches/${branchId}/stock/movements${qs({ type: mvType || undefined, page: mvPage, pageSize: 50 })}`
      : null,
  );
  const items = useApi<InventoryItemView[]>(
    canView && (tab === 'items' || itemDrawer) ? '/inventory-items?includeInactive=true' : null,
  );
  const suppliers = useApi<SupplierView[]>(
    canView && (tab === 'suppliers' || tab === 'items' || itemDrawer) ? '/suppliers' : null,
  );
  const canLedger = can('report.financial', null);
  const balances = useApi<SupplierBalanceRow[]>(
    canView && canLedger && tab === 'suppliers' ? '/suppliers/balances' : null,
  );
  const balanceOf = (id: string) => balances.data?.find((b) => b.supplierId === id);

  if (!canView) return <ForbiddenState />;

  const saveMinimum = async () => {
    if (!minRow || !branchId) return;
    const v = parseQty(minValue);
    if (v === null) {
      toast.error('Geçerli bir miktar girin.');
      return;
    }
    try {
      await api(`/branches/${branchId}/stock/${minRow.inventoryItemId}`, {
        method: 'PATCH',
        body: { minimumQuantity: v },
      });
      toast.success('Kritik seviye kaydedildi.');
      setMinRow(null);
      void stock.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const TABS: { key: Tab; label: string; icon: typeof Boxes }[] = [
    { key: 'stock', label: 'Stok durumu', icon: Boxes },
    { key: 'movements', label: 'Hareketler', icon: History },
    { key: 'items', label: 'Stok kartları', icon: ClipboardList },
    { key: 'suppliers', label: 'Tedarikçiler', icon: Truck },
  ];

  return (
    <>
      <PageHeader
        title="Stok"
        description="Şube stoğu, tedarik girişi, fire, sayım ve transfer. Satışlar reçeteye göre stoktan otomatik düşer."
        actions={
          <div className="flex flex-wrap gap-2">
            {branches.length > 1 && (tab === 'stock' || tab === 'movements') ? (
              <Select
                aria-label="Şube"
                value={branchId ?? ''}
                onChange={(e) => select(e.target.value)}
                className="w-44"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            ) : null}
            {tab === 'items' && manageCards ? (
              <Button
                icon={<Plus className="size-4" aria-hidden />}
                onClick={() => setItemDrawer({ item: null })}
              >
                Stok kartı
              </Button>
            ) : null}
            {tab === 'suppliers' && manageSuppliers ? (
              <Button
                icon={<Plus className="size-4" aria-hidden />}
                onClick={() => setSupplierDrawer({ supplier: null })}
              >
                Tedarikçi
              </Button>
            ) : null}
          </div>
        }
      />

      <div role="tablist" aria-label="Stok" className="mb-5 grid grid-cols-2 gap-2 sm:flex">
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            type="button"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border px-4 text-sm font-medium transition ${
              tab === t.key
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-surface hover:bg-surface-muted'
            }`}
          >
            <t.icon className="size-4 shrink-0" aria-hidden />
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'stock' ? (
        <div className="space-y-5">
          {stock.data ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard label="Stok kalemi" value={stock.data.totals.items} icon={Boxes} />
              <StatCard
                label="Azalan"
                value={stock.data.totals.low}
                icon={AlertTriangle}
                tone="warning"
                hint="Kritik seviyede veya altında"
              />
              <StatCard
                label="Tükenen"
                value={stock.data.totals.out}
                icon={PackageMinus}
                tone="danger"
              />
              <StatCard
                label="Stok değeri"
                value={formatMoney(stock.data.totals.valueMinor)}
                icon={Scale}
                tone="info"
                hint={`Satışlar ${DEDUCTION_LABELS[stock.data.deduction]} düşer`}
              />
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <Segmented
              label="Stok filtresi"
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: 'Tümü' },
                { value: 'low', label: 'Azalan' },
                { value: 'out', label: 'Tükenen' },
              ]}
            />
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Stok kalemi ara…"
              className="w-64"
            />
          </div>
          <div className="rounded-card-lg border border-border bg-surface">
            {stock.error ? (
              <ErrorState message={stock.error.message} onRetry={stock.reload} />
            ) : !stock.data ? (
              <div className="px-6 py-4">
                <LoadingRows rows={8} />
              </div>
            ) : stock.data.rows.length === 0 ? (
              <EmptyState
                icon={Boxes}
                title={filter === 'all' && !search ? 'Henüz stok kartı yok' : 'Eşleşen kalem yok'}
                description={
                  filter === 'all' && !search
                    ? 'Önce "Stok kartları" sekmesinden malzemelerinizi ekleyin, sonra tedarik girişi yapın.'
                    : undefined
                }
                action={
                  filter === 'all' && !search && manageCards ? (
                    <Button onClick={() => setTab('items')}>Stok kartlarına git</Button>
                  ) : undefined
                }
              />
            ) : (
              <DataTable<BranchStockRow>
                caption="Şube stoğu"
                rows={stock.data.rows}
                rowKey={(r) => r.inventoryItemId}
                columns={[
                  {
                    key: 'name',
                    header: 'Kalem',
                    cell: (r) => (
                      <div>
                        <div className="font-medium">{r.name}</div>
                        <div className="text-xs text-muted">
                          {r.supplier ?? 'Tedarikçi yok'}
                          {r.sku ? ` · ${r.sku}` : ''}
                        </div>
                      </div>
                    ),
                  },
                  {
                    key: 'qty',
                    header: 'Miktar',
                    numeric: true,
                    cell: (r) => (
                      <div>
                        <div className={`font-semibold ${r.level === 'out' ? 'text-danger' : ''}`}>
                          {formatQty(r.quantity, r.unit)}
                        </div>
                        <div className="text-xs text-muted">
                          kritik{' '}
                          {r.minimumQuantity > 0 ? formatQty(r.minimumQuantity, r.unit) : '—'}
                        </div>
                      </div>
                    ),
                  },
                  {
                    key: 'level',
                    header: 'Durum',
                    cell: (r) => <Badge tone={LEVEL_TONES[r.level]}>{LEVEL_LABELS[r.level]}</Badge>,
                  },
                  {
                    key: 'value',
                    header: 'Değer',
                    numeric: true,
                    hideOnMobile: true,
                    cell: (r) => (
                      <div>
                        <div>{formatMoney(r.valueMinor)}</div>
                        <div className="text-xs text-muted">
                          {formatMoney(r.unitCostMinor)} / {UNIT_LABELS[r.unit]}
                        </div>
                      </div>
                    ),
                  },
                  ...(manage
                    ? [
                        {
                          key: 'actions',
                          header: 'İşlem',
                          cell: (r: BranchStockRow) => (
                            <div className="flex justify-end gap-1">
                              <Button
                                size="sm"
                                variant="secondary"
                                icon={<PackagePlus className="size-4" aria-hidden />}
                                onClick={() => setMovement({ row: r, kind: 'purchase_in' })}
                              >
                                Giriş
                              </Button>
                              <DropdownMenu
                                label={`${r.name} işlemleri`}
                                trigger={<MoreHorizontal className="size-4" aria-hidden />}
                                items={[
                                  {
                                    label: 'Fire / zayi',
                                    icon: <PackageMinus className="size-4" />,
                                    onSelect: () => setMovement({ row: r, kind: 'waste' }),
                                  },
                                  {
                                    label: 'Sayım',
                                    icon: <ClipboardList className="size-4" />,
                                    onSelect: () => setMovement({ row: r, kind: 'count' }),
                                  },
                                  {
                                    label: 'Düzeltme',
                                    icon: <SlidersHorizontal className="size-4" />,
                                    onSelect: () =>
                                      setMovement({ row: r, kind: 'manual_adjustment' }),
                                  },
                                  ...(branches.length > 1
                                    ? [
                                        {
                                          label: 'Şubeye transfer',
                                          icon: <ArrowLeftRight className="size-4" />,
                                          onSelect: () =>
                                            setMovement({ row: r, kind: 'transfer' as const }),
                                        },
                                      ]
                                    : []),
                                  'separator' as const,
                                  {
                                    label: 'Kritik seviye',
                                    icon: <AlertTriangle className="size-4" />,
                                    onSelect: () => {
                                      setMinValue(qtyToInput(r.minimumQuantity));
                                      setMinRow(r);
                                    },
                                  },
                                ]}
                              />
                            </div>
                          ),
                        },
                      ]
                    : []),
                ]}
              />
            )}
          </div>
        </div>
      ) : null}

      {tab === 'movements' ? (
        <div className="space-y-4">
          <Select
            aria-label="Hareket türü"
            value={mvType}
            onChange={(e) => {
              setMvType(e.target.value as StockMovementType | '');
              setMvPage(1);
            }}
            className="w-56"
          >
            <option value="">Tüm hareketler</option>
            {(Object.keys(MOVEMENT_LABELS) as StockMovementType[]).map((k) => (
              <option key={k} value={k}>
                {MOVEMENT_LABELS[k]}
              </option>
            ))}
          </Select>
          <div className="rounded-card-lg border border-border bg-surface">
            {movements.error ? (
              <ErrorState message={movements.error.message} onRetry={movements.reload} />
            ) : !movements.data ? (
              <div className="px-6 py-4">
                <LoadingRows rows={8} />
              </div>
            ) : movements.data.items.length === 0 ? (
              <EmptyState
                icon={History}
                title="Hareket yok"
                description="Tedarik girişi, satış, fire ve sayımlar burada listelenir."
              />
            ) : (
              <>
                <DataTable<StockMovementView>
                  caption="Stok hareketleri"
                  rows={movements.data.items}
                  rowKey={(m) => m.id}
                  columns={[
                    {
                      key: 'at',
                      header: 'Zaman',
                      cell: (m) =>
                        new Date(m.createdAt).toLocaleString('tr-TR', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        }),
                    },
                    {
                      key: 'item',
                      header: 'Kalem',
                      cell: (m) => <span className="font-medium">{m.inventoryItem.name}</span>,
                    },
                    {
                      key: 'type',
                      header: 'Tür',
                      cell: (m) => (
                        <div>
                          <div>{MOVEMENT_LABELS[m.type]}</div>
                          <div className="text-xs text-muted">
                            {m.order
                              ? `Sipariş #${m.order.orderNumber} · ${m.order.productName}`
                              : ''}
                            {m.counterpartBranch ? m.counterpartBranch : ''}
                            {m.note && !m.order
                              ? `${m.counterpartBranch ? ' · ' : ''}${m.note}`
                              : ''}
                          </div>
                        </div>
                      ),
                    },
                    {
                      key: 'qty',
                      header: 'Miktar',
                      numeric: true,
                      cell: (m) => (
                        <span className={m.quantity < 0 ? 'text-danger' : 'text-success'}>
                          {m.quantity > 0 ? '+' : ''}
                          {formatQty(m.quantity, m.inventoryItem.unit)}
                        </span>
                      ),
                    },
                    {
                      key: 'by',
                      header: 'Yapan',
                      hideOnMobile: true,
                      cell: (m) => m.createdBy ?? 'Sistem',
                    },
                  ]}
                />
                <div className="px-6 py-3">
                  <Pagination
                    page={mvPage}
                    pageSize={50}
                    total={movements.data.total}
                    onPage={setMvPage}
                  />
                </div>
              </>
            )}
          </div>
        </div>
      ) : null}

      {tab === 'items' ? (
        <div className="rounded-card-lg border border-border bg-surface">
          {items.error ? (
            <ErrorState message={items.error.message} onRetry={items.reload} />
          ) : !items.data ? (
            <div className="px-6 py-4">
              <LoadingRows rows={6} />
            </div>
          ) : items.data.length === 0 ? (
            <EmptyState
              icon={ClipboardList}
              title="Stok kartı yok"
              description="Malzemelerinizi (et, ekmek, sebze, içecek…) birimi ve maliyetiyle ekleyin."
              action={
                manageCards ? (
                  <Button onClick={() => setItemDrawer({ item: null })}>Stok kartı ekle</Button>
                ) : undefined
              }
            />
          ) : (
            <DataTable<InventoryItemView>
              caption="Stok kartları"
              rows={items.data}
              rowKey={(i) => i.id}
              columns={[
                {
                  key: 'name',
                  header: 'Ad',
                  cell: (i) => (
                    <div>
                      <div className="font-medium">{i.name}</div>
                      {i.sku ? <div className="text-xs text-muted">{i.sku}</div> : null}
                    </div>
                  ),
                },
                { key: 'unit', header: 'Birim', cell: (i) => UNIT_LABELS[i.unit] },
                {
                  key: 'cost',
                  header: 'Birim maliyet',
                  numeric: true,
                  cell: (i) => formatMoney(i.unitCostMinor),
                },
                {
                  key: 'supplier',
                  header: 'Tedarikçi',
                  hideOnMobile: true,
                  cell: (i) => i.supplier?.name ?? '—',
                },
                {
                  key: 'recipes',
                  header: 'Reçete',
                  numeric: true,
                  hideOnMobile: true,
                  cell: (i) => `${i.recipeCount} ürün`,
                },
                {
                  key: 'status',
                  header: 'Durum',
                  cell: (i) => (
                    <Badge tone={i.isActive ? 'success' : 'neutral'}>
                      {i.isActive ? 'Aktif' : 'Pasif'}
                    </Badge>
                  ),
                },
                ...(manageCards
                  ? [
                      {
                        key: 'edit',
                        header: '',
                        cell: (i: InventoryItemView) => (
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={<Pencil className="size-4" aria-hidden />}
                            onClick={() => setItemDrawer({ item: i })}
                          >
                            Düzenle
                          </Button>
                        ),
                      },
                    ]
                  : []),
              ]}
            />
          )}
        </div>
      ) : null}

      {tab === 'suppliers' ? (
        <div className="rounded-card-lg border border-border bg-surface">
          {suppliers.error ? (
            <ErrorState message={suppliers.error.message} onRetry={suppliers.reload} />
          ) : !suppliers.data ? (
            <div className="px-6 py-4">
              <LoadingRows rows={5} />
            </div>
          ) : suppliers.data.length === 0 ? (
            <EmptyState
              icon={Truck}
              title="Tedarikçi yok"
              description="Malzeme aldığınız firmaları ekleyin; stok kartlarına bağlayın."
              action={
                manageSuppliers ? (
                  <Button onClick={() => setSupplierDrawer({ supplier: null })}>
                    Tedarikçi ekle
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <DataTable<SupplierView>
              caption="Tedarikçiler"
              rows={suppliers.data}
              rowKey={(s) => s.id}
              columns={[
                {
                  key: 'name',
                  header: 'Firma',
                  cell: (s) => (
                    <div>
                      <div className="font-medium">{s.name}</div>
                      {s.contactName ? (
                        <div className="text-xs text-muted">{s.contactName}</div>
                      ) : null}
                    </div>
                  ),
                },
                {
                  key: 'contact',
                  header: 'İletişim',
                  cell: (s) => (
                    <div className="text-sm">
                      {s.phone ? (
                        <a href={`tel:${s.phone}`} className="text-primary hover:underline">
                          {s.phone}
                        </a>
                      ) : (
                        '—'
                      )}
                      {s.email ? <div className="text-xs text-muted">{s.email}</div> : null}
                    </div>
                  ),
                },
                {
                  key: 'items',
                  header: 'Kalem',
                  numeric: true,
                  hideOnMobile: true,
                  cell: (s) => s.itemCount,
                },
                ...(canLedger
                  ? [
                      {
                        key: 'balance',
                        header: 'Cari bakiye',
                        numeric: true,
                        cell: (s: SupplierView) => {
                          const b = balanceOf(s.id);
                          if (!b) return <span className="text-muted">—</span>;
                          return (
                            <div>
                              <div className="font-medium tabular-nums">
                                {formatMoney(b.balanceMinor)}
                              </div>
                              {b.overdueMinor > 0 ? (
                                <div className="text-xs text-danger tabular-nums">
                                  Vadesi geçen {formatMoney(b.overdueMinor)}
                                </div>
                              ) : null}
                            </div>
                          );
                        },
                      },
                    ]
                  : []),
                {
                  key: 'status',
                  header: 'Durum',
                  cell: (s) => (
                    <Badge tone={s.isActive ? 'success' : 'neutral'}>
                      {s.isActive ? 'Aktif' : 'Pasif'}
                    </Badge>
                  ),
                },
                ...(manageSuppliers || canLedger
                  ? [
                      {
                        key: 'edit',
                        header: '',
                        cell: (s: SupplierView) => (
                          <div className="flex justify-end gap-1">
                            {canLedger ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                icon={<ClipboardList className="size-4" aria-hidden />}
                                onClick={() => setLedgerFor(s.id)}
                              >
                                Cari
                              </Button>
                            ) : null}
                            {manageSuppliers ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                icon={<Pencil className="size-4" aria-hidden />}
                                onClick={() => setSupplierDrawer({ supplier: s })}
                              >
                                Düzenle
                              </Button>
                            ) : null}
                          </div>
                        ),
                      },
                    ]
                  : []),
              ]}
            />
          )}
        </div>
      ) : null}

      {branchId && movement ? (
        <MovementDialog
          branchId={branchId}
          row={movement.row}
          kind={movement.kind}
          onClose={() => setMovement(null)}
          onSaved={() => {
            setMovement(null);
            void stock.reload();
          }}
        />
      ) : null}

      <Modal
        open={minRow !== null}
        onClose={() => setMinRow(null)}
        title={minRow ? `Kritik seviye · ${minRow.name}` : ''}
        description="Miktar bu seviyeye inince kalem 'Azaldı' olarak işaretlenir ve mutfakta uyarı görünür."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setMinRow(null)}>
              Vazgeç
            </Button>
            <Button onClick={saveMinimum}>Kaydet</Button>
          </div>
        }
      >
        <Input
          inputMode="decimal"
          aria-label="Kritik seviye"
          value={minValue}
          onChange={(e) => setMinValue(e.target.value)}
        />
      </Modal>

      <ItemDrawer
        open={itemDrawer !== null}
        item={itemDrawer?.item ?? null}
        suppliers={suppliers.data ?? []}
        onClose={() => setItemDrawer(null)}
        onSaved={() => {
          setItemDrawer(null);
          void items.reload();
        }}
      />
      <SupplierLedgerDrawer
        supplierId={ledgerFor}
        canRecord={can('expense.manage', null)}
        onClose={() => setLedgerFor(null)}
        onChanged={() => void balances.reload()}
      />
      <SupplierDrawer
        open={supplierDrawer !== null}
        supplier={supplierDrawer?.supplier ?? null}
        onClose={() => setSupplierDrawer(null)}
        onSaved={() => {
          setSupplierDrawer(null);
          void suppliers.reload();
        }}
      />
    </>
  );
}
