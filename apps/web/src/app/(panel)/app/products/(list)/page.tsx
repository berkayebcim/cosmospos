'use client';

import { Download, ImageIcon, Plus, Upload, UtensilsCrossed } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useState } from 'react';
import type { CategoryView, Paginated, ProductSummary } from '@cosmospos/types';
import { useSession } from '../../../../../components/session/session-provider';
import { Badge, StatusPill } from '../../../../../components/ui/badge';
import { Button } from '../../../../../components/ui/button';
import {
  DataTable,
  FilterBar,
  Pagination,
  SearchInput,
  Segmented,
  type Column,
} from '../../../../../components/ui/data';
import { Select, Switch } from '../../../../../components/ui/form';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingRows,
} from '../../../../../components/ui/layout';
import { useToast } from '../../../../../components/ui/overlay';
import { api } from '../../../../../lib/auth-client';
import { mediaSrc } from '../../../../../lib/media';
import { STATION_LABELS, STOCK_LABELS } from '../../../../../lib/menu-labels';
import { formatMoney, formatPercentBps } from '../../../../../lib/money';
import { errorMessage, qs, useApi } from '../../../../../lib/use-api';
import { ImportDialog } from './import-dialog';

type ActiveFilter = 'all' | 'true' | 'false';

export default function ProductsPage() {
  const { can } = useSession();
  const router = useRouter();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [active, setActive] = useState<ActiveFilter>('all');
  const [page, setPage] = useState(1);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const manage = can('product.edit', null);

  const categories = useApi<CategoryView[]>(can('menu.view') ? '/categories' : null);
  const list = useApi<Paginated<ProductSummary>>(
    can('menu.view')
      ? `/products${qs({
          page,
          pageSize: 25,
          search,
          categoryId,
          active: active === 'all' ? undefined : active,
        })}`
      : null,
  );
  const onSearch = useCallback((v: string) => {
    setSearch(v);
    setPage(1);
  }, []);

  if (!can('menu.view')) return <ForbiddenState />;

  async function toggleActive(p: ProductSummary, isActive: boolean) {
    list.setData((prev) =>
      prev
        ? { ...prev, items: prev.items.map((x) => (x.id === p.id ? { ...x, isActive } : x)) }
        : prev,
    );
    try {
      await api(`/products/${p.id}`, { method: 'PATCH', body: { isActive } });
      toast.success(
        isActive ? `"${p.name}" menüde gösteriliyor.` : `"${p.name}" menüden gizlendi.`,
      );
    } catch (err) {
      toast.error(errorMessage(err));
      await list.reload();
    }
  }

  async function exportCsv() {
    setExporting(true);
    try {
      const blob = await api<Blob>('/products/export', { blob: true });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `menu-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setExporting(false);
    }
  }

  const columns: Column<ProductSummary>[] = [
    {
      key: 'name',
      header: 'Ürün',
      cell: (p) => {
        const src = mediaSrc(p.image);
        return (
          <span className="flex min-w-0 items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-surface-muted">
              {src ? (
                <img src={src} alt="" className="size-full object-cover" loading="lazy" />
              ) : (
                <ImageIcon className="size-4 text-muted" aria-hidden />
              )}
            </span>
            <span className="min-w-0">
              <Link
                href={`/app/products/${p.id}`}
                className="block truncate font-medium hover:text-primary"
                onClick={(e) => e.stopPropagation()}
              >
                {p.name}
              </Link>
              <span className="block truncate text-xs text-muted">{p.categoryName}</span>
            </span>
          </span>
        );
      },
    },
    {
      key: 'price',
      header: 'Fiyat',
      numeric: true,
      cell: (p) => (
        <span className="tabular-nums">
          {p.variantCount > 0 ? (
            <span className="text-muted">{p.variantCount} varyant · </span>
          ) : null}
          {formatMoney(p.basePriceMinor)}
        </span>
      ),
    },
    {
      key: 'tax',
      header: 'KDV',
      numeric: true,
      hideOnMobile: true,
      cell: (p) => <span className="tabular-nums">{formatPercentBps(p.taxRateBps)}</span>,
    },
    {
      key: 'station',
      header: 'İstasyon',
      hideOnMobile: true,
      cell: (p) => STATION_LABELS[p.stationType] ?? p.stationType,
    },
    {
      key: 'stock',
      header: 'Stok',
      cell: (p) =>
        p.stockStatus === 'in_stock' ? (
          <span className="text-muted">Stokta</span>
        ) : (
          <Badge tone={p.stockStatus === 'low' ? 'warning' : 'danger'}>
            {STOCK_LABELS[p.stockStatus]}
          </Badge>
        ),
    },
    {
      key: 'active',
      header: 'Menüde',
      cell: (p) =>
        manage ? (
          <span onClick={(e) => e.stopPropagation()}>
            <Switch
              checked={p.isActive}
              onChange={(v) => void toggleActive(p, v)}
              label={<span className="sr-only">{p.name} menüde gösterilsin</span>}
            />
          </span>
        ) : (
          <StatusPill status={p.isActive ? 'active' : 'inactive'} />
        ),
    },
  ];

  const filtered = Boolean(search || categoryId || active !== 'all');

  return (
    <div className="rounded-card-lg border border-border bg-surface shadow-card">
      <FilterBar
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              icon={<Download className="size-4" aria-hidden />}
              loading={exporting}
              onClick={() => void exportCsv()}
            >
              Dışa aktar
            </Button>
            {manage ? (
              <>
                <Button
                  variant="secondary"
                  icon={<Upload className="size-4" aria-hidden />}
                  onClick={() => setImporting(true)}
                >
                  İçe aktar
                </Button>
                <Button
                  icon={<Plus className="size-4" aria-hidden />}
                  onClick={() => router.push('/app/products/new')}
                  disabled={categories.data?.length === 0}
                  title={categories.data?.length === 0 ? 'Önce bir kategori ekleyin' : undefined}
                >
                  Ürün ekle
                </Button>
              </>
            ) : null}
          </div>
        }
      >
        <SearchInput
          value={search}
          onChange={onSearch}
          placeholder="Ürün adı veya kısa ad"
          label="Ürün ara"
        />
        <Select
          aria-label="Kategori filtresi"
          value={categoryId}
          onChange={(e) => {
            setCategoryId(e.target.value);
            setPage(1);
          }}
          className="w-full sm:w-52"
        >
          <option value="">Tüm kategoriler</option>
          {(categories.data ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.parentId ? `— ${c.name}` : c.name}
            </option>
          ))}
        </Select>
        <Segmented
          label="Durum filtresi"
          value={active}
          onChange={(v) => {
            setActive(v);
            setPage(1);
          }}
          options={[
            { value: 'all', label: 'Tümü' },
            { value: 'true', label: 'Menüde' },
            { value: 'false', label: 'Gizli' },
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
          icon={UtensilsCrossed}
          title={filtered ? 'Filtrelerle eşleşen ürün yok' : 'Henüz ürün yok'}
          description={
            filtered
              ? 'Aramayı veya filtreleri değiştirin.'
              : categories.data?.length === 0
                ? 'Önce Kategoriler ekranından bir kategori oluşturun.'
                : 'Ürünleri tek tek ekleyebilir ya da CSV dosyasıyla toplu içe aktarabilirsiniz.'
          }
          action={
            manage && !filtered && categories.data?.length ? (
              <Button
                icon={<Plus className="size-4" aria-hidden />}
                onClick={() => router.push('/app/products/new')}
              >
                İlk ürünü ekle
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <DataTable
            caption="Ürünler"
            columns={columns}
            rows={list.data.items}
            rowKey={(p) => p.id}
            onRowClick={(p) => router.push(`/app/products/${p.id}`)}
          />
          <Pagination
            page={list.data.page}
            pageSize={list.data.pageSize}
            total={list.data.total}
            onPage={setPage}
          />
        </>
      )}
      {importing ? (
        <ImportDialog
          onClose={() => setImporting(false)}
          onImported={async (msg) => {
            setImporting(false);
            toast.success(msg);
            await list.reload();
          }}
        />
      ) : null}
    </div>
  );
}
