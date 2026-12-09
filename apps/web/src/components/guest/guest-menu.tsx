'use client';

import { AlertTriangle, Clock, ImageIcon, Info, Search, UtensilsCrossed, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PublicMenu, PublicProduct } from '@orbitora/types';
import { apiBaseUrl } from '../../lib/api';
import { mediaSrc } from '../../lib/media';
import { formatMoney } from '../../lib/money';
import { Spinner } from '../ui/spinner';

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

const PRESENCE_TEXT = { contains: 'İçerir', may_contain: 'İz miktarda içerebilir' } as const;

function ProductSheet({
  product,
  currency,
  onClose,
}: {
  product: PublicProduct;
  currency: string;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      prev?.focus();
    };
  }, [onClose]);
  const img = mediaSrc(product.image);
  const n = product.nutrition;
  const nutritionRows = n
    ? (
        [
          ['Enerji', n.energyKcal, 'kcal'],
          ['Protein', n.proteinG, 'g'],
          ['Karbonhidrat', n.carbohydrateG, 'g'],
          ['Şeker', n.sugarG, 'g'],
          ['Yağ', n.fatG, 'g'],
          ['Doymuş yağ', n.saturatedFatG, 'g'],
          ['Lif', n.fiberG, 'g'],
          ['Tuz', n.saltG, 'g'],
        ] as const
      ).filter(([, v]) => v !== null)
    : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
      role="presentation"
    >
      <button
        type="button"
        aria-label="Kapat"
        className="absolute inset-0 bg-black/50 motion-safe:animate-[orb-fade_150ms_ease-out]"
        onClick={onClose}
        tabIndex={-1}
      />
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="product-sheet-title"
        className="relative max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl bg-surface pb-[env(safe-area-inset-bottom)] shadow-2xl outline-none motion-safe:animate-[orb-sheet-up_240ms_cubic-bezier(0.2,0.8,0.2,1)] sm:max-w-lg sm:rounded-3xl"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Kapat"
          className="absolute right-3 top-3 z-10 inline-flex size-10 cursor-pointer items-center justify-center rounded-full bg-black/45 text-white backdrop-blur transition hover:bg-black/60"
        >
          <X className="size-5" aria-hidden />
        </button>
        {img ? (
          <img src={img} alt="" className="aspect-[4/3] w-full object-cover" />
        ) : (
          <div className="h-14" />
        )}
        <div className="space-y-5 p-5">
          <div>
            <h2 id="product-sheet-title" className="text-xl font-semibold">
              {product.name}
            </h2>
            <p className="mt-1 text-lg font-semibold text-primary tabular-nums">
              {product.variants.length > 0
                ? `${formatMoney(Math.min(...product.variants.map((v) => v.priceMinor)), currency)}'den başlayan`
                : formatMoney(product.priceMinor, currency)}
            </p>
            {product.description ? (
              <p className="mt-2 text-sm leading-relaxed text-muted">{product.description}</p>
            ) : null}
            <div className="mt-3 flex flex-wrap gap-2 text-xs text-muted">
              {product.portionLabel ? (
                <span className="rounded-full bg-surface-muted px-2.5 py-1">
                  {product.portionLabel}
                </span>
              ) : null}
              {product.weightGrams ? (
                <span className="rounded-full bg-surface-muted px-2.5 py-1">
                  {product.weightGrams} g
                </span>
              ) : null}
              {product.servingSize ? (
                <span className="rounded-full bg-surface-muted px-2.5 py-1">
                  {product.servingSize}
                </span>
              ) : null}
              {product.prepTimeMinutes ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-surface-muted px-2.5 py-1">
                  <Clock className="size-3" aria-hidden /> ~{product.prepTimeMinutes} dk
                </span>
              ) : null}
            </div>
          </div>

          {product.stockStatus === 'out_of_stock' ? (
            <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm font-medium text-danger">
              Bu ürün şu an tükendi.
            </p>
          ) : null}

          {product.variants.length > 0 ? (
            <section>
              <h3 className="mb-2 text-sm font-semibold">Seçenekler</h3>
              <ul className="divide-y divide-border rounded-xl border border-border">
                {product.variants.map((v) => (
                  <li key={v.id} className="flex items-center justify-between px-3 py-2.5 text-sm">
                    <span>
                      {v.name}
                      {v.weightGrams ? (
                        <span className="text-muted"> · {v.weightGrams} g</span>
                      ) : null}
                    </span>
                    <span className="font-medium tabular-nums">
                      {formatMoney(v.priceMinor, currency)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {product.modifierGroups.map((g) => (
            <section key={g.id}>
              <h3 className="mb-2 text-sm font-semibold">{g.name}</h3>
              <ul className="flex flex-wrap gap-2">
                {g.modifiers.map((m) => (
                  <li key={m.id} className="rounded-full border border-border px-3 py-1 text-sm">
                    {m.name}
                    {m.priceDeltaMinor > 0 ? (
                      <span className="text-muted">
                        {' '}
                        +{formatMoney(m.priceDeltaMinor, currency)}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ))}

          {product.ingredients.length > 0 || product.ingredientsText ? (
            <section>
              <h3 className="mb-2 text-sm font-semibold">İçindekiler</h3>
              <p className="text-sm leading-relaxed text-muted">
                {product.ingredientsText ?? product.ingredients.map((i) => i.name).join(', ')}
              </p>
            </section>
          ) : null}

          <section>
            <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
              <AlertTriangle className="size-4 text-warning" aria-hidden /> Alerjen bilgisi
            </h3>
            {product.allergens.length > 0 ? (
              <ul className="flex flex-wrap gap-2">
                {product.allergens.map((a) => (
                  <li
                    key={a.code}
                    className={`rounded-full px-3 py-1 text-sm ${
                      a.presence === 'contains'
                        ? 'bg-warning/15 text-foreground'
                        : 'border border-dashed border-warning/60 text-muted'
                    }`}
                  >
                    {a.name}
                    <span className="sr-only">
                      : {PRESENCE_TEXT[a.presence as keyof typeof PRESENCE_TEXT] ?? ''}
                    </span>
                    {a.presence === 'may_contain' ? <span aria-hidden> (iz)</span> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">İşletme bu ürün için alerjen bildirmedi.</p>
            )}
            <p className="mt-2 text-xs text-muted">
              Alerjiniz varsa sipariş vermeden önce lütfen personele danışın.
            </p>
          </section>

          {nutritionRows.length > 0 ? (
            <section>
              <h3 className="mb-2 text-sm font-semibold">
                Besin değerleri{' '}
                <span className="font-normal text-muted">
                  ({n!.basis === 'per_100g' ? '100 g' : '1 porsiyon'})
                </span>
              </h3>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
                {nutritionRows.map(([label, value, unit]) => (
                  <div key={label} className="flex justify-between border-b border-border/60 py-1">
                    <dt className="text-muted">{label}</dt>
                    <dd className="tabular-nums">
                      {value} {unit}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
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
  return (
    <div className="mx-auto min-h-dvh max-w-2xl bg-background pb-16">
      <header className="bg-navy px-5 pb-6 pt-[max(1.5rem,env(safe-area-inset-top))] text-white">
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
        </div>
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

      {open ? <ProductSheet product={open} currency={currency} onClose={close} /> : null}
    </div>
  );
}
