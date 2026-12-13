'use client';

import { AlertTriangle, Check, Clock } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { PublicModifierGroup, PublicProduct } from '@cosmospos/types';
import { mediaSrc } from '../../lib/media';
import { formatMoney } from '../../lib/money';
import type { CartLine } from './cart';
import { Sheet, Stepper } from './sheet';

const PRESENCE_TEXT = { contains: 'İçerir', may_contain: 'İz miktarda içerebilir' } as const;

const groupMax = (g: PublicModifierGroup) => (g.kind === 'choice' ? 1 : g.maxSelect);

function groupHint(g: PublicModifierGroup): string {
  const max = groupMax(g);
  if (g.minSelect > 0 && max === g.minSelect) return `${g.minSelect} seçim zorunlu`;
  if (g.minSelect > 0)
    return max ? `En az ${g.minSelect}, en fazla ${max}` : `En az ${g.minSelect}`;
  return max ? `İsteğe bağlı · en fazla ${max}` : 'İsteğe bağlı';
}

/** Product details and, when ordering is open, option selection and "add to cart". */
export function ProductSheet({
  product,
  currency,
  canOrder,
  onClose,
  onAdd,
}: {
  product: PublicProduct;
  currency: string;
  canOrder: boolean;
  onClose: () => void;
  onAdd: (line: Omit<CartLine, 'key'>) => void;
}) {
  const defaultVariant = product.variants.find((v) => v.isDefault) ?? product.variants[0] ?? null;
  const [variantId, setVariantId] = useState<string | null>(defaultVariant?.id ?? null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState('');
  const [showErrors, setShowErrors] = useState(false);

  const out = product.stockStatus === 'out_of_stock';
  const orderable = canOrder && !out;
  const variant = product.variants.find((v) => v.id === variantId) ?? null;
  const modifiers = product.modifierGroups.flatMap((g) => g.modifiers);
  const delta = modifiers
    .filter((m) => picked.has(m.id))
    .reduce((s, m) => s + m.priceDeltaMinor, 0);
  const unit = (variant?.priceMinor ?? product.priceMinor) + delta;

  const missing = useMemo(
    () =>
      product.modifierGroups.filter(
        (g) => g.modifiers.filter((m) => picked.has(m.id)).length < g.minSelect,
      ),
    [product.modifierGroups, picked],
  );

  function toggle(g: PublicModifierGroup, id: string) {
    setPicked((prev) => {
      const next = new Set(prev);
      const max = groupMax(g);
      if (next.has(id)) {
        next.delete(id);
        return next;
      }
      if (max === 1) for (const m of g.modifiers) next.delete(m.id);
      else if (max !== null && g.modifiers.filter((m) => next.has(m.id)).length >= max) return prev;
      next.add(id);
      return next;
    });
  }

  function add() {
    if (missing.length > 0) {
      setShowErrors(true);
      document
        .getElementById(`group-${missing[0]!.id}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const removable = product.ingredients.filter((i) => removed.has(i.id));
    onAdd({
      productId: product.id,
      name: product.name,
      variantId: variant?.id ?? null,
      variantName: variant?.name ?? null,
      modifierIds: modifiers.filter((m) => picked.has(m.id)).map((m) => m.id),
      modifierNames: modifiers.filter((m) => picked.has(m.id)).map((m) => m.name),
      removedIngredientIds: removable.map((i) => i.id),
      removedNames: removable.map((i) => i.name),
      quantity,
      note: note.trim() || null,
      unitMinor: unit,
    });
  }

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
  const removable = product.ingredients.filter((i) => i.isRemovable);
  const optionRow =
    'flex min-h-12 w-full cursor-pointer items-center gap-3 px-3 py-2.5 text-left text-sm transition hover:bg-surface-muted';

  return (
    <Sheet
      labelledBy="product-sheet-title"
      onClose={onClose}
      closeOnImage={!!img}
      footer={
        orderable ? (
          <div className="flex items-center gap-3">
            <Stepper value={quantity} onChange={setQuantity} label="Adet" />
            <button
              type="button"
              onClick={add}
              className="flex h-12 flex-1 cursor-pointer items-center justify-between gap-2 rounded-full bg-primary px-5 font-semibold text-primary-foreground transition hover:brightness-105 active:scale-[0.99]"
            >
              <span>Sepete ekle</span>
              <span className="tabular-nums">{formatMoney(unit * quantity, currency)}</span>
            </button>
          </div>
        ) : undefined
      }
    >
      {img ? (
        <img src={img} alt="" className="aspect-[4/3] w-full object-cover" />
      ) : (
        <div className="h-14" />
      )}
      <div className="space-y-6 p-5">
        <div>
          <h2 id="product-sheet-title" className="guest-display pr-10 text-[26px] font-semibold">
            {product.name}
          </h2>
          <p className="mt-1 text-lg font-semibold text-primary tabular-nums">
            {product.variants.length > 0
              ? `${formatMoney(Math.min(...product.variants.map((v) => v.priceMinor)), currency)}'den başlayan`
              : formatMoney(product.priceMinor, currency)}
            {product.campaign && product.variants.length === 0 ? (
              <s className="ml-2 text-sm font-normal text-muted">
                {formatMoney(product.campaign.listPriceMinor, currency)}
              </s>
            ) : null}
          </p>
          {product.campaign ? (
            <p className="mt-1 text-xs font-medium text-primary">
              Kampanya: {product.campaign.name}
            </p>
          ) : null}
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

        {out ? (
          <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm font-medium text-danger">
            Bu ürün şu an tükendi.
          </p>
        ) : null}

        {product.variants.length > 0 ? (
          <fieldset>
            <legend className="mb-2 text-sm font-semibold">Seçenek</legend>
            <div className="divide-y divide-border overflow-hidden rounded-xl border border-border">
              {product.variants.map((v) => (
                <label key={v.id} className={optionRow}>
                  <input
                    type="radio"
                    name="variant"
                    className="size-4 accent-[var(--color-primary)]"
                    checked={variantId === v.id}
                    onChange={() => setVariantId(v.id)}
                    disabled={!orderable}
                  />
                  <span className="flex-1">
                    {v.name}
                    {v.weightGrams ? (
                      <span className="text-muted"> · {v.weightGrams} g</span>
                    ) : null}
                  </span>
                  <span className="font-medium tabular-nums">
                    {formatMoney(v.priceMinor, currency)}
                    {v.listPriceMinor !== null ? (
                      <s className="ml-1 text-xs text-muted">
                        {formatMoney(v.listPriceMinor, currency)}
                      </s>
                    ) : null}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}

        {product.modifierGroups.map((g) => {
          const err = showErrors && missing.includes(g);
          const max = groupMax(g);
          return (
            <fieldset key={g.id} id={`group-${g.id}`} aria-describedby={`hint-${g.id}`}>
              <legend className="mb-2 flex w-full items-baseline justify-between gap-2 text-sm font-semibold">
                <span>{g.name}</span>
                <span
                  id={`hint-${g.id}`}
                  className={`text-xs font-normal ${err ? 'text-danger' : 'text-muted'}`}
                >
                  {groupHint(g)}
                </span>
              </legend>
              <div
                className={`divide-y divide-border overflow-hidden rounded-xl border ${err ? 'border-danger' : 'border-border'}`}
              >
                {g.modifiers.map((m) => (
                  <label key={m.id} className={optionRow}>
                    <input
                      type={max === 1 ? 'radio' : 'checkbox'}
                      name={`group-${g.id}`}
                      className="size-4 accent-[var(--color-primary)]"
                      checked={picked.has(m.id)}
                      onChange={() => toggle(g, m.id)}
                      onClick={(e) => {
                        // Allow unselecting an optional single choice.
                        if (max === 1 && picked.has(m.id) && g.minSelect === 0) {
                          e.preventDefault();
                          toggle(g, m.id);
                        }
                      }}
                      disabled={!orderable}
                    />
                    <span className="flex-1">{m.name}</span>
                    {m.priceDeltaMinor > 0 ? (
                      <span className="text-muted tabular-nums">
                        +{formatMoney(m.priceDeltaMinor, currency)}
                      </span>
                    ) : null}
                  </label>
                ))}
              </div>
              {err ? (
                <p className="mt-1.5 text-xs text-danger" role="alert">
                  Lütfen seçim yapın.
                </p>
              ) : null}
            </fieldset>
          );
        })}

        {orderable && removable.length > 0 ? (
          <fieldset>
            <legend className="mb-2 text-sm font-semibold">Çıkarılsın</legend>
            <div className="flex flex-wrap gap-2">
              {removable.map((i) => {
                const on = removed.has(i.id);
                return (
                  <button
                    key={i.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      setRemoved((prev) => {
                        const next = new Set(prev);
                        if (on) next.delete(i.id);
                        else next.add(i.id);
                        return next;
                      })
                    }
                    className={`inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-sm transition ${
                      on
                        ? 'border-danger bg-danger/10 text-danger line-through'
                        : 'border-border hover:bg-surface-muted'
                    }`}
                  >
                    {on ? <Check className="size-3.5" aria-hidden /> : null}
                    {i.name}
                  </button>
                );
              })}
            </div>
          </fieldset>
        ) : null}

        {orderable ? (
          <label className="block">
            <span className="mb-2 block text-sm font-semibold">
              Not <span className="font-normal text-muted">(isteğe bağlı)</span>
            </span>
            <textarea
              value={note}
              maxLength={280}
              rows={2}
              onChange={(e) => setNote(e.target.value)}
              placeholder="ör. az pişmiş, sos ayrı"
              className="w-full resize-none rounded-xl border border-border bg-surface px-3 py-2.5 text-base outline-none focus:border-primary"
            />
          </label>
        ) : null}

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
                  <span className="sr-only">: {PRESENCE_TEXT[a.presence]}</span>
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
              {nutritionRows.map(([label, value, unitLabel]) => (
                <div key={label} className="flex justify-between border-b border-border/60 py-1">
                  <dt className="text-muted">{label}</dt>
                  <dd className="tabular-nums">
                    {value} {unitLabel}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ) : null}
      </div>
    </Sheet>
  );
}
