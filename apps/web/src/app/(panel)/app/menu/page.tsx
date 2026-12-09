'use client';

import { ArrowDown, ArrowUp, BookOpen, ImageIcon } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { BranchMenu, BranchMenuProduct } from '@cosmospos/types';
import { useBranches } from '../../../../components/shell/branch-context';
import { useSession } from '../../../../components/session/session-provider';
import { Badge } from '../../../../components/ui/badge';
import { Button } from '../../../../components/ui/button';
import { Input, Select, Switch } from '../../../../components/ui/form';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingRows,
  PageHeader,
} from '../../../../components/ui/layout';
import { IconButton, useToast } from '../../../../components/ui/overlay';
import { api } from '../../../../lib/auth-client';
import { mediaSrc } from '../../../../lib/media';
import { STOCK_LABELS } from '../../../../lib/menu-labels';
import { formatMoney, inputToMinor, minorToInput } from '../../../../lib/money';
import { errorMessage, useApi } from '../../../../lib/use-api';

type Patch = Partial<Pick<BranchMenuProduct, 'isAvailable' | 'priceOverrideMinor' | 'stockStatus'>>;

/** Branch price input: saves on blur / Enter; empty clears the override. */
function PriceOverride({
  product,
  currency,
  disabled,
  onSave,
}: {
  product: BranchMenuProduct;
  currency: string;
  disabled: boolean;
  onSave: (value: number | null) => Promise<boolean>;
}) {
  const [value, setValue] = useState(minorToInput(product.priceOverrideMinor));
  const [invalid, setInvalid] = useState(false);
  useEffect(() => setValue(minorToInput(product.priceOverrideMinor)), [product.priceOverrideMinor]);

  if (product.hasVariants) {
    return <span className="text-xs text-muted">Varyant fiyatları geçerli</span>;
  }
  async function commit() {
    const next = value.trim() === '' ? null : inputToMinor(value);
    if (value.trim() !== '' && next === null) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    if (next === product.priceOverrideMinor) return;
    if (!(await onSave(next))) setValue(minorToInput(product.priceOverrideMinor));
  }
  return (
    <div className="flex items-center gap-2">
      <Input
        value={value}
        disabled={disabled}
        inputMode="decimal"
        placeholder={minorToInput(product.basePriceMinor)}
        aria-label={`${product.name} şube fiyatı`}
        aria-invalid={invalid || undefined}
        title={`Boş bırakılırsa genel fiyat (${formatMoney(product.basePriceMinor, currency)}) geçerli olur`}
        className={`h-9 w-28 text-right tabular-nums ${invalid ? 'border-danger' : ''}`}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
      {product.priceOverrideMinor !== null ? <Badge tone="info">Şube fiyatı</Badge> : null}
    </div>
  );
}

export default function MenuManagementPage() {
  const { can } = useSession();
  const { branches, selected, select } = useBranches();
  const toast = useToast();
  const branchId = selected !== 'all' ? selected : (branches[0]?.id ?? null);
  const menu = useApi<BranchMenu>(
    can('menu.view') && branchId ? `/branches/${branchId}/menu` : null,
  );
  const [busy, setBusy] = useState(false);

  if (!can('menu.view')) return <ForbiddenState />;
  const editBranch = branchId ? can('product.edit', branchId) : false;
  const reorder = can('product.edit', null);
  const currency = menu.data?.branch.currency ?? 'TRY';

  async function update(p: BranchMenuProduct, patch: Patch): Promise<boolean> {
    if (!branchId) return false;
    const apply = (next: Partial<BranchMenuProduct>) =>
      menu.setData((prev) =>
        prev
          ? {
              ...prev,
              categories: prev.categories.map((c) => ({
                ...c,
                products: c.products.map((x) => (x.id === p.id ? { ...x, ...next } : x)),
              })),
            }
          : prev,
      );
    apply(patch);
    try {
      const saved = await api<BranchMenuProduct>(`/branches/${branchId}/products/${p.id}`, {
        method: 'PUT',
        body: patch,
      });
      apply(saved);
      return true;
    } catch (err) {
      apply({
        isAvailable: p.isAvailable,
        priceOverrideMinor: p.priceOverrideMinor,
        stockStatus: p.stockStatus,
      });
      toast.error(errorMessage(err));
      return false;
    }
  }

  async function move(products: BranchMenuProduct[], index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= products.length) return;
    const ids = products.map((p) => p.id);
    [ids[index], ids[target]] = [ids[target]!, ids[index]!];
    setBusy(true);
    try {
      await api('/products/reorder', { method: 'POST', body: { ids } });
      await menu.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const categories = menu.data?.categories.filter((c) => c.products.length > 0) ?? [];

  return (
    <>
      <PageHeader
        title="Menü Yönetimi"
        description="Şubeye göre satış durumu, şube fiyatı ve stok. Ürün içeriği Ürünler ekranından düzenlenir."
        actions={
          branches.length > 1 ? (
            <Select
              aria-label="Şube"
              value={branchId ?? ''}
              onChange={(e) => select(e.target.value)}
              className="w-56"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          ) : null
        }
      />
      {!branchId ? (
        <div className="rounded-card-lg border border-border bg-surface">
          <EmptyState
            icon={BookOpen}
            title="Şube yok"
            description="Menüyü yönetmek için önce bir şube ekleyin."
          />
        </div>
      ) : menu.error ? (
        <div className="rounded-card-lg border border-border bg-surface">
          <ErrorState message={menu.error.message} onRetry={menu.reload} />
        </div>
      ) : !menu.data ? (
        <div className="rounded-card-lg border border-border bg-surface px-6 py-4">
          <LoadingRows rows={8} />
        </div>
      ) : categories.length === 0 ? (
        <div className="rounded-card-lg border border-border bg-surface">
          <EmptyState
            icon={BookOpen}
            title="Menüde ürün yok"
            description="Kategori ve ürün ekledikten sonra şube ayarlarını burada yapabilirsiniz."
            action={
              can('product.edit', null) ? (
                <Link href="/app/products/new">
                  <Button>Ürün ekle</Button>
                </Link>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="space-y-6">
          {categories.map((c) => (
            <section
              key={c.id}
              aria-labelledby={`cat-${c.id}`}
              className="rounded-card-lg border border-border bg-surface shadow-card"
            >
              <header className="flex items-center gap-2 border-b border-border px-4 py-3 sm:px-6">
                <h2 id={`cat-${c.id}`} className="font-semibold">
                  {c.name}
                </h2>
                <span className="text-xs text-muted">{c.products.length} ürün</span>
                {!c.isActive ? <Badge tone="neutral">Kategori gizli</Badge> : null}
              </header>
              <ul className="divide-y divide-border">
                {c.products.map((p, i) => {
                  const src = mediaSrc(p.image);
                  const dim = !p.isActive || !p.isAvailable;
                  return (
                    <li
                      key={p.id}
                      className="flex flex-col gap-3 px-4 py-3 sm:px-6 lg:flex-row lg:items-center"
                    >
                      <div
                        className={`flex min-w-0 flex-1 items-center gap-3 ${dim ? 'opacity-60' : ''}`}
                      >
                        <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-surface-muted">
                          {src ? (
                            <img
                              src={src}
                              alt=""
                              className="size-full object-cover"
                              loading="lazy"
                            />
                          ) : (
                            <ImageIcon className="size-4 text-muted" aria-hidden />
                          )}
                        </span>
                        <div className="min-w-0">
                          <Link
                            href={`/app/products/${p.id}`}
                            className="block truncate font-medium hover:text-primary"
                          >
                            {p.name}
                          </Link>
                          <p className="text-xs text-muted tabular-nums">
                            Genel fiyat {formatMoney(p.basePriceMinor, currency)}
                            {!p.isActive ? ' · tüm şubelerde gizli' : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 lg:gap-5">
                        <PriceOverride
                          product={p}
                          currency={currency}
                          disabled={!editBranch}
                          onSave={(v) => update(p, { priceOverrideMinor: v })}
                        />
                        <Select
                          aria-label={`${p.name} stok durumu`}
                          value={p.stockStatus}
                          disabled={!editBranch}
                          onChange={(e) =>
                            void update(p, {
                              stockStatus: e.target.value as BranchMenuProduct['stockStatus'],
                            })
                          }
                          className="h-9 w-32"
                        >
                          {Object.entries(STOCK_LABELS).map(([k, label]) => (
                            <option key={k} value={k}>
                              {label}
                            </option>
                          ))}
                        </Select>
                        <Switch
                          checked={p.isAvailable}
                          disabled={!editBranch}
                          onChange={(v) => void update(p, { isAvailable: v })}
                          label={
                            <span className="text-sm">
                              Satışta<span className="sr-only"> — {p.name}</span>
                            </span>
                          }
                        />
                        {reorder ? (
                          <div className="flex">
                            <IconButton
                              label={`${p.name} yukarı taşı`}
                              onClick={() => void move(c.products, i, -1)}
                              className={i === 0 || busy ? 'pointer-events-none opacity-30' : ''}
                            >
                              <ArrowUp className="size-4" aria-hidden />
                            </IconButton>
                            <IconButton
                              label={`${p.name} aşağı taşı`}
                              onClick={() => void move(c.products, i, 1)}
                              className={
                                i === c.products.length - 1 || busy
                                  ? 'pointer-events-none opacity-30'
                                  : ''
                              }
                            >
                              <ArrowDown className="size-4" aria-hidden />
                            </IconButton>
                          </div>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
