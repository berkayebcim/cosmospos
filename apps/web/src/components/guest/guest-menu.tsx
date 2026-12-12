'use client';

import { ClipboardList, ImageIcon, Info, Search, ShoppingBag, UtensilsCrossed } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  GuestOrderView,
  GuestPaymentOptions,
  PublicMenu,
  PublicProduct,
} from '@cosmospos/types';
import { apiBaseUrl } from '../../lib/api';
import { mediaSrc } from '../../lib/media';
import { formatMoney } from '../../lib/money';
import { useToast } from '../ui/overlay';
import { Spinner } from '../ui/spinner';
import { guestKey, useCart } from './cart';
import { CallButtons } from './call-buttons';
import { CartSheet, OrdersSheet } from './cart-sheet';
import { fetchPaymentOptions, PaySheet } from './pay-sheet';
import { ProductSheet } from './product-sheet';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'error'; status: number | null; message: string }
  | { kind: 'ready'; menu: PublicMenu };

export async function fetchPublicMenu(token: string): Promise<LoadState> {
  const base = apiBaseUrl();
  if (!base) return { kind: 'error', status: null, message: 'Menü servisine ulaşılamıyor.' };
  try {
    const res = await fetch(`${base}/public/qr/${encodeURIComponent(token)}/menu`, {
      cache: 'no-store',
      headers: { accept: 'application/json' },
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { message?: unknown } | null;
      const message =
        res.status === 429
          ? 'Çok fazla istek gönderildi. Lütfen biraz sonra tekrar deneyin.'
          : typeof body?.message === 'string'
            ? body.message
            : 'Menü yüklenemedi.';
      return { kind: 'error', status: res.status, message };
    }
    return { kind: 'ready', menu: (await res.json()) as PublicMenu };
  } catch {
    return {
      kind: 'error',
      status: null,
      message: 'Bağlantı kurulamadı. İnternetinizi kontrol edip tekrar deneyin.',
    };
  }
}

function ProductCard({
  product,
  currency,
  onOpen,
}: {
  product: PublicProduct;
  currency: string;
  onOpen: () => void;
}) {
  const img = mediaSrc(product.image);
  const out = product.stockStatus === 'out_of_stock';
  const fromPrice =
    product.variants.length > 0 ? Math.min(...product.variants.map((v) => v.priceMinor)) : null;
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`flex w-full cursor-pointer gap-3 rounded-2xl border border-border bg-surface p-3 text-left transition active:scale-[0.99] hover:border-primary/40 hover:shadow-sm ${
        out ? 'opacity-60' : ''
      }`}
    >
      <div className="min-w-0 flex-1 py-0.5">
        <h3 className="font-semibold leading-snug">{product.name}</h3>
        {product.description ? (
          <p className="mt-1 line-clamp-2 text-sm leading-snug text-muted">{product.description}</p>
        ) : null}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="font-semibold text-primary tabular-nums">
            {fromPrice !== null
              ? `${formatMoney(fromPrice, currency)}+`
              : formatMoney(product.priceMinor, currency)}
          </span>
          {product.campaign && fromPrice === null ? (
            <s className="text-sm text-muted tabular-nums">
              {formatMoney(product.campaign.listPriceMinor, currency)}
            </s>
          ) : null}
          {product.campaign ? (
            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
              {product.campaign.name}
            </span>
          ) : null}
          {out ? (
            <span className="rounded-full bg-danger/10 px-2 py-0.5 text-xs font-medium text-danger">
              Tükendi
            </span>
          ) : product.stockStatus === 'low' ? (
            <span className="rounded-full bg-warning/15 px-2 py-0.5 text-xs font-medium text-warning">
              Son birkaç porsiyon
            </span>
          ) : null}
          {product.allergens.length > 0 ? (
            <span className="inline-flex items-center gap-1 text-xs text-muted">
              <Info className="size-3" aria-hidden /> {product.allergens.length} alerjen
            </span>
          ) : null}
        </div>
      </div>
      <div className="size-24 shrink-0 overflow-hidden rounded-xl bg-surface-muted">
        {img ? (
          <img src={img} alt="" loading="lazy" className="size-full object-cover" />
        ) : (
          <div className="flex size-full items-center justify-center text-muted/60">
            <ImageIcon className="size-6" aria-hidden />
          </div>
        )}
      </div>
    </button>
  );
}

/** Mobile guest menu opened by a table QR code. */
export function GuestMenu({ token }: { token: string }) {
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [query, setQuery] = useState('');
  const [active, setActive] = useState<string | null>(null);
  const [open, setOpen] = useState<PublicProduct | null>(null);
  const sections = useRef(new Map<string, HTMLElement>());
  const chips = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setState({ kind: 'loading' });
    setState(await fetchPublicMenu(token));
  }, [token]);
  useEffect(() => {
    void load();
  }, [load]);

  const menu = state.kind === 'ready' ? state.menu : null;
  const groups = useMemo(() => {
    if (!menu) return [];
    const q = query.trim().toLocaleLowerCase('tr');
    const match = (p: PublicProduct) =>
      !q ||
      p.name.toLocaleLowerCase('tr').includes(q) ||
      (p.description ?? '').toLocaleLowerCase('tr').includes(q);
    const top = menu.categories.filter((c) => c.parentId === null);
    return top
      .map((c) => {
        const ids = new Set([
          c.id,
          ...menu.categories.filter((s) => s.parentId === c.id).map((s) => s.id),
        ]);
        return {
          category: c,
          products: menu.products.filter((p) => ids.has(p.categoryId) && match(p)),
        };
      })
      .filter((g) => g.products.length > 0);
  }, [menu, query]);

  // Scroll spy for the category chips.
  useEffect(() => {
    if (groups.length === 0) return;
    const io = new IntersectionObserver(
      (entries) => {
        const top = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setActive(top.target.id.replace('cat-', ''));
      },
      { rootMargin: '-120px 0px -60% 0px' },
    );
    sections.current.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [groups]);

  useEffect(() => {
    if (!active) return;
    chips.current
      ?.querySelector(`[data-cat="${active}"]`)
      ?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }, [active]);

  const close = useCallback(() => setOpen(null), []);
  const toast = useToast();
  const cart = useCart(token, menu);
  const [sheet, setSheet] = useState<'cart' | 'orders' | 'pay' | null>(null);
  const [payment, setPayment] = useState<GuestPaymentOptions | null>(null);
  const [orderNote, setOrderNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [orders, setOrders] = useState<GuestOrderView[]>([]);
  // Reused when a send is retried (e.g. network drop) so the order is never placed twice.
  const pendingKey = useRef<string | null>(null);

  // Opening the cart re-reads the menu, so a campaign that just ended is not shown as the price.
  useEffect(() => {
    if (sheet !== 'cart') return;
    void fetchPublicMenu(token).then((next) => {
      if (next.kind === 'ready') setState(next);
    });
  }, [sheet, token]);

  // What may be paid changes with every order and payment at the table: ask when it is shown.
  useEffect(() => {
    if (sheet !== 'orders' || orders.length === 0) return;
    void fetchPaymentOptions(token).then(setPayment);
  }, [sheet, orders, token]);

  const loadOrders = useCallback(async () => {
    const base = apiBaseUrl();
    if (!base) return;
    try {
      const res = await fetch(
        `${base}/public/qr/${encodeURIComponent(token)}/orders?guestKey=${encodeURIComponent(guestKey())}`,
        { cache: 'no-store' },
      );
      if (res.ok) setOrders((await res.json()) as GuestOrderView[]);
    } catch {
      // Offline: keep the last known statuses.
    }
  }, [token]);

  // Poll while the page is visible and there is an order still in progress.
  const live = orders.some(
    (o) => !['served', 'completed', 'cancelled', 'rejected'].includes(o.status),
  );
  useEffect(() => {
    if (!menu) return;
    void loadOrders();
  }, [menu, loadOrders]);
  useEffect(() => {
    if (!live && sheet !== 'orders') return;
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') void loadOrders();
    }, 10_000);
    // Coming back to the tab (phone unlocked) refreshes at once.
    const onVisible = () => document.visibilityState === 'visible' && void loadOrders();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [live, sheet, loadOrders]);

  useEffect(() => {
    pendingKey.current = null;
  }, [cart.lines, orderNote]);

  async function submit() {
    const base = apiBaseUrl();
    if (!base || cart.lines.length === 0) return;
    pendingKey.current ??= crypto.randomUUID();
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await fetch(`${base}/public/qr/${encodeURIComponent(token)}/orders`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          idempotencyKey: pendingKey.current,
          guestKey: guestKey(),
          note: orderNote.trim() || null,
          items: cart.lines.map((l) => ({
            productId: l.productId,
            variantId: l.variantId,
            modifierIds: l.modifierIds,
            removedIngredientIds: l.removedIngredientIds,
            quantity: l.quantity,
            note: l.note,
          })),
        }),
      });
      const body = (await res.json().catch(() => null)) as
        | (GuestOrderView & { message?: unknown; details?: { path: string; message: string }[] })
        | null;
      if (!res.ok) {
        pendingKey.current = null;
        setSubmitError(
          res.status === 429
            ? 'Çok sık sipariş denendi. Lütfen bir dakika sonra tekrar deneyin.'
            : (body?.details?.[0]?.message ??
                (typeof body?.message === 'string' ? body.message : 'Sipariş gönderilemedi.')),
        );
        // Menu may have changed (sold out, price): refresh it.
        if (res.status === 409 || res.status === 400) void fetchPublicMenu(token).then(setState);
        return;
      }
      pendingKey.current = null;
      cart.clear();
      setOrderNote('');
      setSheet('orders');
      toast.success(`Siparişiniz alındı (#${body!.orderNumber}).`);
      await loadOrders();
    } catch {
      setSubmitError('Bağlantı kurulamadı. Tekrar denediğinizde sipariş iki kez gönderilmez.');
    } finally {
      setSubmitting(false);
    }
  }

  if (state.kind === 'loading') {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Spinner label="Menü yükleniyor" className="size-8 text-primary" />
      </div>
    );
  }
  if (state.kind === 'error') {
    const invalid = state.status === 404 || state.status === 400;
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
        <div className="flex size-14 items-center justify-center rounded-2xl bg-surface-muted text-muted">
          <UtensilsCrossed className="size-7" aria-hidden />
        </div>
        <div>
          <h1 className="text-lg font-semibold">
            {invalid ? 'QR kod geçersiz' : 'Menü yüklenemedi'}
          </h1>
          <p className="mt-1 max-w-sm text-sm text-muted">{state.message}</p>
        </div>
        {!invalid ? (
          <button
            type="button"
            onClick={() => void load()}
            className="h-11 cursor-pointer rounded-xl bg-primary px-5 text-sm font-medium text-primary-foreground"
          >
            Tekrar dene
          </button>
        ) : null}
      </div>
    );
  }

  const m = state.menu;
  const currency = m.branch.currency;
  const canOrder = m.orderingEnabled && m.branch.isOpenNow !== false;
  return (
    <div className="mx-auto min-h-dvh max-w-2xl bg-background pb-28">
      <header className="orb-sky bg-ink px-5 pb-6 pt-[max(1.5rem,env(safe-area-inset-top))] text-white">
        <p className="text-xs font-medium uppercase tracking-wider text-white/60">
          {m.branch.name}
        </p>
        <h1 className="mt-1 text-2xl font-semibold">{m.restaurant.name}</h1>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="rounded-full bg-white/12 px-3 py-1 font-medium">
            Masa {m.table.number}
            {m.table.name && m.table.name !== `Masa ${m.table.number}` ? ` · ${m.table.name}` : ''}
          </span>
          {m.branch.isOpenNow === false ? (
            <span className="rounded-full bg-warning/25 px-3 py-1 font-medium">Şu an kapalı</span>
          ) : m.branch.isOpenNow ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/25 px-3 py-1 font-medium">
              <span className="size-2 rounded-full bg-primary" aria-hidden /> Açık
            </span>
          ) : null}
          {orders.length > 0 ? (
            <button
              type="button"
              onClick={() => setSheet('orders')}
              className="ml-auto inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full bg-white/12 px-3 py-1 font-medium transition hover:bg-white/20"
            >
              <ClipboardList className="size-4" aria-hidden />
              Siparişlerim
              {live ? (
                <span className="size-2 animate-pulse rounded-full bg-primary" aria-hidden />
              ) : null}
            </button>
          ) : null}
        </div>
        {canOrder ? <CallButtons token={token} /> : null}
        {!canOrder ? (
          <p className="mt-4 rounded-xl bg-white/10 px-3 py-2 text-sm text-white/85">
            Şube şu an kapalı olduğu için QR ile sipariş alınmıyor; menüyü inceleyebilirsiniz.
          </p>
        ) : null}
      </header>

      <div className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur">
        <div className="px-4 pt-3">
          <label className="relative block">
            <span className="sr-only">Menüde ara</span>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
              aria-hidden
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Menüde ara"
              className="h-11 w-full rounded-xl border border-border bg-surface pl-9 pr-3 text-base outline-none focus:border-primary"
            />
          </label>
        </div>
        <nav aria-label="Kategoriler">
          <div ref={chips} className="flex gap-2 overflow-x-auto px-4 py-3 [scrollbar-width:none]">
            {groups.map(({ category }) => (
              <a
                key={category.id}
                data-cat={category.id}
                href={`#cat-${category.id}`}
                aria-current={active === category.id ? 'true' : undefined}
                className={`shrink-0 rounded-full px-4 py-2 text-sm font-medium transition ${
                  active === category.id
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-surface text-foreground ring-1 ring-border'
                }`}
              >
                {category.name}
              </a>
            ))}
          </div>
        </nav>
      </div>

      {groups.length === 0 ? (
        <p className="px-6 py-16 text-center text-sm text-muted">
          {query ? 'Aramanızla eşleşen ürün yok.' : 'Menüde şu an ürün bulunmuyor.'}
        </p>
      ) : (
        <main className="space-y-8 px-4 pt-5">
          {groups.map(({ category, products }) => (
            <section
              key={category.id}
              id={`cat-${category.id}`}
              ref={(el) => {
                if (el) sections.current.set(category.id, el);
                else sections.current.delete(category.id);
              }}
              className="scroll-mt-32"
              aria-labelledby={`cat-title-${category.id}`}
            >
              <h2 id={`cat-title-${category.id}`} className="mb-1 text-lg font-semibold">
                {category.name}
              </h2>
              {category.description ? (
                <p className="mb-3 text-sm text-muted">{category.description}</p>
              ) : (
                <div className="mb-3" />
              )}
              <div className="space-y-3">
                {products.map((p) => (
                  <ProductCard
                    key={p.id}
                    product={p}
                    currency={currency}
                    onOpen={() => setOpen(p)}
                  />
                ))}
              </div>
            </section>
          ))}
        </main>
      )}

      <footer className="px-6 pt-10 text-center text-xs text-muted">
        Fiyatlara KDV dahildir. Alerjen bilgisi işletme tarafından girilmiştir.
      </footer>

      {cart.count > 0 && !open && sheet === null ? (
        <div className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-2xl px-4 pb-[max(1rem,env(safe-area-inset-bottom))] motion-safe:animate-[orb-sheet-up_240ms_cubic-bezier(0.2,0.8,0.2,1)]">
          <button
            type="button"
            onClick={() => setSheet('cart')}
            className="flex h-14 w-full cursor-pointer items-center gap-3 rounded-full bg-primary px-5 font-semibold text-primary-foreground shadow-xl transition hover:brightness-105 active:scale-[0.99]"
          >
            <span className="relative">
              <ShoppingBag className="size-5" aria-hidden />
              <span className="absolute -right-2 -top-2 flex size-5 items-center justify-center rounded-full bg-white text-[11px] font-bold text-primary tabular-nums">
                {cart.count}
              </span>
            </span>
            <span className="flex-1 text-left">Sepeti gör</span>
            <span className="tabular-nums">{formatMoney(cart.totalMinor, currency)}</span>
          </button>
        </div>
      ) : null}

      {open ? (
        <ProductSheet
          product={open}
          currency={currency}
          canOrder={canOrder}
          onClose={close}
          onAdd={(line) => {
            // The cart bar appearing / updating is the confirmation (a toast would cover it).
            cart.add(line);
            setOpen(null);
          }}
        />
      ) : null}
      {sheet === 'cart' ? (
        <CartSheet
          lines={cart.lines}
          currency={currency}
          totalMinor={cart.totalMinor}
          note={orderNote}
          onNote={setOrderNote}
          onQuantity={cart.setQuantity}
          onSubmit={() => void submit()}
          submitting={submitting}
          error={submitError}
          canOrder={canOrder}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet === 'pay' && payment?.checks.length ? (
        <PaySheet token={token} options={payment} onClose={() => setSheet('orders')} />
      ) : null}
      {sheet === 'orders' ? (
        <OrdersSheet
          orders={orders}
          currency={currency}
          onClose={() => setSheet(null)}
          onPay={payment?.enabled && payment.checks.length > 0 ? () => setSheet('pay') : null}
        />
      ) : null}
    </div>
  );
}
