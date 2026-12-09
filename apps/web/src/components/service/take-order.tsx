'use client';

import { ArrowLeft, Plus, Search, ShoppingBag } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type { PublicProduct, StaffMenu } from '@cosmospos/types';
import { useCart } from '../guest/cart';
import { CartSheet } from '../guest/cart-sheet';
import { ProductSheet } from '../guest/product-sheet';
import { Button } from '../ui/button';
import { Input } from '../ui/form';
import { EmptyState, ErrorState, LoadingRows } from '../ui/layout';
import { useToast } from '../ui/overlay';
import { api } from '../../lib/auth-client';
import { formatMoney } from '../../lib/money';
import { errorMessage, useApi } from '../../lib/use-api';

/** A product can be added in one tap when there is nothing to choose. */
const needsChoices = (p: PublicProduct) =>
  p.variants.length > 1 || p.modifierGroups.length > 0 || p.ingredients.some((i) => i.isRemovable);

/**
 * Waiter takes an order at the table: branch menu, quick add, options sheet,
 * cart and submit (server prices it; staff orders skip kitchen acceptance).
 */
export function TakeOrder({
  branchId,
  table,
  source = 'waiter',
  onDone,
  onCancel,
}: {
  branchId: string;
  /** Null = counter / takeaway sale without a table. */
  table: { id: string; number: number; name: string | null } | null;
  source?: 'waiter' | 'pos';
  onDone: (order: { id: string; orderNumber: number; checkId: string | null }) => void;
  onCancel: () => void;
}) {
  const toast = useToast();
  const menu = useApi<StaffMenu>(`/branches/${branchId}/order-menu`);
  const cart = useCart(`staff:${branchId}:${table?.id ?? 'counter'}`, menu.data ?? null);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>('');
  const [open, setOpen] = useState<PublicProduct | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pendingKey = useRef<string | null>(null);

  const currency = menu.data?.branch.currency ?? 'TRY';
  const products = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr-TR');
    return (menu.data?.products ?? []).filter(
      (p) =>
        (!category || p.categoryId === category) &&
        (!q || p.name.toLocaleLowerCase('tr-TR').includes(q)),
    );
  }, [menu.data, query, category]);

  const quickAdd = (p: PublicProduct) => {
    const variant = p.variants[0] ?? null;
    cart.add({
      productId: p.id,
      name: p.name,
      variantId: variant?.id ?? null,
      variantName: variant?.name ?? null,
      modifierIds: [],
      modifierNames: [],
      removedIngredientIds: [],
      removedNames: [],
      quantity: 1,
      note: null,
      unitMinor: variant?.priceMinor ?? p.priceMinor,
    });
  };

  const submit = async () => {
    setSubmitting(true);
    setError(null);
    pendingKey.current ??= crypto.randomUUID();
    try {
      const order = await api<{ id: string; orderNumber: number; checkId: string | null }>(
        `/branches/${branchId}/orders`,
        {
          method: 'POST',
          body: {
            idempotencyKey: pendingKey.current,
            tableId: table?.id ?? null,
            source,
            note: note.trim() || null,
            items: cart.lines.map((l) => ({
              productId: l.productId,
              variantId: l.variantId,
              modifierIds: l.modifierIds,
              removedIngredientIds: l.removedIngredientIds,
              quantity: l.quantity,
              note: l.note,
            })),
          },
        },
      );
      pendingKey.current = null;
      cart.clear();
      setNote('');
      setCartOpen(false);
      toast.success(`Sipariş #${order.orderNumber} mutfağa gönderildi.`);
      onDone(order);
    } catch (err) {
      setError(errorMessage(err));
      // Menu may have changed (price, stock): refresh so the cart drops what is gone.
      void menu.reload();
    } finally {
      setSubmitting(false);
    }
  };

  const label = table
    ? `Masa ${table.number}${table.name && table.name !== `Masa ${table.number}` ? ` · ${table.name}` : ''}`
    : 'Hızlı satış (masasız)';

  return (
    <div className="pb-24">
      <div className="mb-4 flex items-center gap-3">
        <Button
          variant="secondary"
          onClick={onCancel}
          icon={<ArrowLeft className="size-4" aria-hidden />}
        >
          Geri
        </Button>
        <div>
          <h1 className="text-xl font-semibold">{label} — sipariş al</h1>
          <p className="text-sm text-muted">Fiyatlar şube fiyatıdır; tutar sunucuda hesaplanır.</p>
        </div>
      </div>

      {menu.error ? (
        <ErrorState message={menu.error.message} onRetry={menu.reload} />
      ) : !menu.data ? (
        <LoadingRows rows={8} />
      ) : (
        <>
          <div className="relative mb-3">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
              aria-hidden
            />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ürün ara"
              aria-label="Ürün ara"
              className="pl-9"
            />
          </div>
          <div
            role="tablist"
            aria-label="Kategori"
            className="mb-4 flex gap-2 overflow-x-auto [scrollbar-width:none]"
          >
            {[{ id: '', name: 'Tümü' }, ...menu.data.categories].map((c) => (
              <button
                key={c.id || 'all'}
                type="button"
                role="tab"
                aria-selected={category === c.id}
                onClick={() => setCategory(c.id)}
                className={`inline-flex h-10 shrink-0 cursor-pointer items-center rounded-full border px-4 text-sm font-medium transition ${
                  category === c.id
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-surface hover:bg-surface-muted'
                }`}
              >
                {c.name}
              </button>
            ))}
          </div>

          {products.length === 0 ? (
            <div className="rounded-card-lg border border-border bg-surface">
              <EmptyState
                icon={Search}
                title="Ürün bulunamadı"
                description="Aramayı veya kategoriyi değiştirin."
              />
            </div>
          ) : (
            <ul className="divide-y divide-border rounded-card-lg border border-border bg-surface">
              {products.map((p) => {
                const out = p.stockStatus === 'out_of_stock';
                const inCart = cart.lines
                  .filter((l) => l.productId === p.id)
                  .reduce((n, l) => n + l.quantity, 0);
                return (
                  <li key={p.id} className="flex items-center gap-3 px-4 py-3">
                    <button
                      type="button"
                      disabled={out}
                      onClick={() => setOpen(p)}
                      className="min-w-0 flex-1 cursor-pointer text-left disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <span className="block font-medium">
                        {p.name}
                        {inCart > 0 ? (
                          <span className="ml-2 rounded-full bg-primary/15 px-2 text-xs font-semibold text-primary tabular-nums">
                            {inCart}
                          </span>
                        ) : null}
                      </span>
                      <span className="block text-sm text-muted tabular-nums">
                        {out ? 'Tükendi' : formatMoney(p.priceMinor, currency)}
                        {needsChoices(p) ? ' · seçenekli' : ''}
                      </span>
                    </button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={out}
                      aria-label={`${p.name} ekle`}
                      onClick={() => (needsChoices(p) ? setOpen(p) : quickAdd(p))}
                      icon={<Plus className="size-4" aria-hidden />}
                    >
                      Ekle
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {cart.count > 0 ? (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface/95 p-3 backdrop-blur lg:left-64">
          <button
            type="button"
            onClick={() => {
              setCartOpen(true);
              void menu.reload();
            }}
            className="mx-auto flex h-12 w-full max-w-3xl cursor-pointer items-center justify-between gap-2 rounded-full bg-primary px-5 font-semibold text-primary-foreground transition hover:brightness-105"
          >
            <span className="inline-flex items-center gap-2">
              <ShoppingBag className="size-5" aria-hidden />
              Siparişi gözden geçir ({cart.count})
            </span>
            <span className="tabular-nums">{formatMoney(cart.totalMinor, currency)}</span>
          </button>
        </div>
      ) : null}

      {open ? (
        <ProductSheet
          product={open}
          currency={currency}
          canOrder
          onClose={() => setOpen(null)}
          onAdd={(line) => {
            cart.add(line);
            setOpen(null);
          }}
        />
      ) : null}
      {cartOpen ? (
        <CartSheet
          title={`${label} siparişi`}
          hint="Garson siparişi onay beklemeden mutfağa düşer."
          lines={cart.lines}
          currency={currency}
          totalMinor={cart.totalMinor}
          note={note}
          onNote={setNote}
          onQuantity={cart.setQuantity}
          onSubmit={submit}
          submitting={submitting}
          error={error}
          canOrder
          onClose={() => setCartOpen(false)}
        />
      ) : null}
    </div>
  );
}
