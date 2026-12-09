'use client';

import { ScrollText } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { RecipeOverviewRow } from '@cosmospos/types';
import { RecipeDrawer } from '../../../../components/stock/recipe-drawer';
import { useSession } from '../../../../components/session/session-provider';
import { Badge } from '../../../../components/ui/badge';
import { Button } from '../../../../components/ui/button';
import { DataTable, SearchInput, Segmented } from '../../../../components/ui/data';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingRows,
  PageHeader,
} from '../../../../components/ui/layout';
import { formatMoney } from '../../../../lib/money';
import { useApi } from '../../../../lib/use-api';

export default function RecipesPage() {
  const { can } = useSession();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'missing'>('all');
  const [open, setOpen] = useState<string | null>(null);
  const list = useApi<RecipeOverviewRow[]>(can('stock.view') ? '/recipes' : null);
  const editable = can('recipe.manage', null);

  const rows = useMemo(() => {
    const s = search.toLocaleLowerCase('tr-TR');
    return (list.data ?? []).filter(
      (r) =>
        (!s ||
          r.name.toLocaleLowerCase('tr-TR').includes(s) ||
          r.category.toLocaleLowerCase('tr-TR').includes(s)) &&
        (filter === 'all' || r.recipes.length === 0),
    );
  }, [list.data, search, filter]);

  if (!can('stock.view')) return <ForbiddenState />;
  const missing = (list.data ?? []).filter((r) => r.recipes.length === 0).length;

  return (
    <>
      <PageHeader
        title="Reçeteler"
        description="Ürün başına malzeme miktarları. Satılan ürünün malzemeleri stoktan otomatik düşer ve ürün maliyeti hesaplanır."
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Segmented
          label="Reçete filtresi"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'Tüm ürünler' },
            { value: 'missing', label: `Reçetesiz (${missing})` },
          ]}
        />
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Ürün veya kategori ara…"
          className="w-64"
        />
      </div>
      <div className="rounded-card-lg border border-border bg-surface">
        {list.error ? (
          <ErrorState message={list.error.message} onRetry={list.reload} />
        ) : !list.data ? (
          <div className="px-6 py-4">
            <LoadingRows rows={8} />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            icon={ScrollText}
            title={list.data.length === 0 ? 'Henüz ürün yok' : 'Eşleşen ürün yok'}
          />
        ) : (
          <DataTable<RecipeOverviewRow>
            caption="Reçeteler"
            rows={rows}
            rowKey={(r) => r.productId}
            columns={[
              {
                key: 'name',
                header: 'Ürün',
                cell: (r) => (
                  <div>
                    <div className="font-medium">{r.name}</div>
                    <div className="text-xs text-muted">{r.category}</div>
                  </div>
                ),
              },
              {
                key: 'recipe',
                header: 'Reçete',
                cell: (r) => {
                  const generic = r.recipes.find((x) => x.variantId === null);
                  return r.recipes.length === 0 ? (
                    <Badge tone="warning">Yok</Badge>
                  ) : (
                    <span className="text-sm">
                      {generic ? `${generic.itemCount} malzeme` : ''}
                      {r.recipes.filter((x) => x.variantId).length
                        ? `${generic ? ' · ' : ''}${r.recipes.filter((x) => x.variantId).length} varyant`
                        : ''}
                    </span>
                  );
                },
              },
              {
                key: 'cost',
                header: 'Maliyet',
                numeric: true,
                cell: (r) => {
                  const c = r.recipes.find((x) => x.variantId === null) ?? r.recipes[0];
                  return c ? formatMoney(c.costMinor) : '—';
                },
              },
              {
                key: 'margin',
                header: 'Brüt kâr',
                numeric: true,
                hideOnMobile: true,
                cell: (r) => {
                  const c = r.recipes.find((x) => x.variantId === null);
                  if (!c || !r.priceMinor) return '—';
                  const ratio = c.costMinor / r.priceMinor;
                  return (
                    <div>
                      <div>{formatMoney(r.priceMinor - c.costMinor)}</div>
                      <div className={`text-xs ${ratio > 0.4 ? 'text-warning' : 'text-muted'}`}>
                        maliyet %
                        {(ratio * 100).toLocaleString('tr-TR', { maximumFractionDigits: 1 })}
                      </div>
                    </div>
                  );
                },
              },
              {
                key: 'edit',
                header: '',
                cell: (r) => (
                  <Button
                    size="sm"
                    variant={r.recipes.length ? 'ghost' : 'secondary'}
                    onClick={() => setOpen(r.productId)}
                  >
                    {editable ? (r.recipes.length ? 'Düzenle' : 'Reçete oluştur') : 'Görüntüle'}
                  </Button>
                ),
              },
            ]}
          />
        )}
      </div>
      <RecipeDrawer
        productId={open}
        editable={editable}
        onClose={() => setOpen(null)}
        onSaved={() => {
          setOpen(null);
          void list.reload();
        }}
      />
    </>
  );
}
