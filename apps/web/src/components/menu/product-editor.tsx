'use client';

import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import type {
  AllergenPresence,
  CategoryView,
  MediaRef,
  ModifierGroupView,
  ProductDetail,
  RecipeNutritionView,
} from '@cosmospos/types';
import { productSchema } from '@cosmospos/validation';
import { api } from '../../lib/auth-client';
import { confirmDiscard, useUnsavedChangesWarning } from '../../lib/forms';
import {
  NUTRITION_FIELDS,
  selectionRule,
  STATION_LABELS,
  STOCK_LABELS,
  type NutritionKey,
} from '../../lib/menu-labels';
import { inputToMinor, minorToInput } from '../../lib/money';
import { slugify } from '../../lib/slug';
import { errorMessage, fieldErrors, useApi } from '../../lib/use-api';
import { Alert } from '../ui/alert';
import { Button } from '../ui/button';
import { Segmented } from '../ui/data';
import { Checkbox, FormField, Input, Select, Switch, Textarea } from '../ui/form';
import { ConfirmDialog, IconButton, useToast } from '../ui/overlay';
import { useSession } from '../session/session-provider';
import { ImageUpload } from './image-upload';

interface Allergen {
  id: string;
  code: string;
  nameTr: string;
}

interface VariantRow {
  key: string;
  id?: string;
  name: string;
  price: string;
  weight: string;
  isDefault: boolean;
}

const TAX_PRESETS = [0, 100, 1000, 2000];

let seq = 0;
const newKey = () => `n${++seq}`;
const numOrNull = (v: string) => {
  const s = v.trim().replace(',', '.');
  return s === '' ? null : Number(s);
};
const numToInput = (v: number | null | undefined) =>
  v === null || v === undefined ? '' : String(v).replace('.', ',');

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="grid gap-5 border-b border-border px-4 py-6 last:border-b-0 sm:px-6 lg:grid-cols-[16rem_1fr] lg:gap-8">
      <div>
        <h2 className="font-semibold">{title}</h2>
        {description ? <p className="mt-1 text-sm text-muted">{description}</p> : null}
      </div>
      <div className="min-w-0 space-y-4">{children}</div>
    </section>
  );
}

/** Create / edit form for one product, used by /app/products/new and /app/products/[id]. */
export function ProductEditor({
  product,
  canEdit,
  onSaved,
}: {
  product: ProductDetail | null;
  canEdit: boolean;
  /** Called after an existing product was saved (the page reloads it). */
  onSaved?: () => Promise<void>;
}) {
  const router = useRouter();
  const toast = useToast();
  const categories = useApi<CategoryView[]>('/categories');
  const groups = useApi<ModifierGroupView[]>('/modifier-groups');
  const allergens = useApi<Allergen[]>('/allergens');
  const { can, hasModule } = useSession();
  const canRecipe = Boolean(product) && hasModule('module.stock') && can('stock.view');
  const [fromRecipe, setFromRecipe] = useState<{ loading: boolean; note: string | null }>({
    loading: false,
    note: null,
  });

  const [name, setName] = useState(product?.name ?? '');
  const [slug, setSlug] = useState(product?.slug ?? '');
  const [slugTouched, setSlugTouched] = useState(Boolean(product));
  const [categoryId, setCategoryId] = useState(product?.categoryId ?? '');
  const [description, setDescription] = useState(product?.description ?? '');
  const [price, setPrice] = useState(minorToInput(product?.basePriceMinor));
  const [taxPercent, setTaxPercent] = useState(
    product ? numToInput(product.taxRateBps / 100) : '10',
  );
  const [stationType, setStationType] = useState(product?.stationType ?? 'hot');
  const [prepTime, setPrepTime] = useState(numToInput(product?.prepTimeMinutes));
  const [weight, setWeight] = useState(numToInput(product?.weightGrams));
  const [portionLabel, setPortionLabel] = useState(product?.portionLabel ?? '');
  const [servingSize, setServingSize] = useState(product?.servingSize ?? '');
  const [ingredientsText, setIngredientsText] = useState(product?.ingredientsText ?? '');
  const [ingredients, setIngredients] = useState(
    product?.ingredients.map((i) => ({ key: newKey(), ...i })) ?? [],
  );
  const [newIngredient, setNewIngredient] = useState('');
  const [variants, setVariants] = useState<VariantRow[]>(
    product?.variants.map((v) => ({
      key: v.id,
      id: v.id,
      name: v.name,
      price: minorToInput(v.priceMinor),
      weight: numToInput(v.weightGrams),
      isDefault: v.isDefault,
    })) ?? [],
  );
  const [groupIds, setGroupIds] = useState<string[]>(product?.modifierGroupIds ?? []);
  const [allergenMap, setAllergenMap] = useState<Record<string, AllergenPresence>>(
    Object.fromEntries(product?.allergens.map((a) => [a.code, a.presence]) ?? []),
  );
  const [hasNutrition, setHasNutrition] = useState(Boolean(product?.nutrition));
  const [basis, setBasis] = useState<'per_serving' | 'per_100g'>(
    product?.nutrition?.basis ?? 'per_serving',
  );
  const [nutrition, setNutrition] = useState<Record<NutritionKey, string>>(
    Object.fromEntries(
      NUTRITION_FIELDS.map(([k]) => [k, numToInput(product?.nutrition?.[k])]),
    ) as Record<NutritionKey, string>,
  );
  const [isActive, setIsActive] = useState(product?.isActive ?? true);
  const [stockStatus, setStockStatus] = useState(product?.stockStatus ?? 'in_stock');
  const [image, setImage] = useState<MediaRef | null>(product?.image ?? null);

  /** Fills the label from the recipe; nothing is saved until the form is saved. */
  const fillFromRecipe = async () => {
    if (!product) return;
    setFromRecipe({ loading: true, note: null });
    try {
      const r = await api<RecipeNutritionView>(`/products/${product.id}/recipe-nutrition`);
      if (!r.recipeFound) {
        setFromRecipe({
          loading: false,
          note: 'Bu ürünün reçetesi yok. Önce Stok › Reçeteler ekranından reçete girin.',
        });
        return;
      }
      setDirty(true);
      setHasNutrition(true);
      setBasis('per_serving');
      setNutrition(
        Object.fromEntries(
          NUTRITION_FIELDS.map(([k]) => [k, numToInput(r.nutrition[k])]),
        ) as Record<NutritionKey, string>,
      );
      // Recipe allergens are added; hand-declared ones stay ("contains" wins).
      setAllergenMap((prev) => {
        const next = { ...prev };
        for (const a of r.allergens) {
          if (next[a.code] !== 'contains') next[a.code] = a.presence;
        }
        return next;
      });
      const parts = [
        `Reçeteden hesaplandı${r.weightG ? ` (porsiyon ≈ ${r.weightG} g)` : ''}.`,
        r.missing.length
          ? `Besin değeri girilmemiş stok kartları: ${r.missing.join(', ')} — bu yüzden bazı alanlar boş kaldı.`
          : '',
        'Kontrol edip kaydedin.',
      ];
      setFromRecipe({ loading: false, note: parts.filter(Boolean).join(' ') });
    } catch (err) {
      setFromRecipe({ loading: false, note: errorMessage(err) });
    }
  };

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [dirty, setDirty] = useState(false);
  useUnsavedChangesWarning(dirty);

  /** Wraps a setter so any edit marks the form dirty. */
  const edit =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      setDirty(true);
      set(v);
    };

  function buildPayload() {
    const local: Record<string, string> = {};
    const base = inputToMinor(price);
    if (base === null) local.basePriceMinor = 'Geçerli bir fiyat girin (ör. 245 veya 245,50)';
    const tax = numOrNull(taxPercent);
    if (tax === null || !Number.isFinite(tax)) local.taxRateBps = 'KDV oranı girin';
    const variantRows = variants.map((v, i) => {
      const p = inputToMinor(v.price);
      if (p === null) local[`variants.${i}.priceMinor`] = 'Geçerli bir fiyat girin';
      return {
        id: v.id,
        name: v.name,
        priceMinor: p ?? 0,
        weightGrams: numOrNull(v.weight),
        isDefault: v.isDefault,
        isActive: true,
      };
    });
    const body = {
      categoryId,
      name,
      slug,
      description: description || null,
      basePriceMinor: base ?? 0,
      taxRateBps: Math.round((tax ?? 0) * 100),
      weightGrams: numOrNull(weight),
      portionLabel: portionLabel || null,
      servingSize: servingSize || null,
      ingredientsText: ingredientsText || null,
      prepTimeMinutes: numOrNull(prepTime),
      stationType,
      stockStatus,
      isActive,
      variants: variantRows,
      modifierGroupIds: groupIds,
      allergens: Object.entries(allergenMap).map(([code, presence]) => ({ code, presence })),
      ingredients: ingredients.map(({ name: n, isRemovable }) => ({ name: n, isRemovable })),
      nutrition: hasNutrition
        ? {
            basis,
            ...Object.fromEntries(NUTRITION_FIELDS.map(([k]) => [k, numOrNull(nutrition[k])])),
          }
        : null,
    };
    return { body, local };
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const { body, local } = buildPayload();
    const parsed = productSchema.safeParse(body);
    const next: Record<string, string> = { ...local };
    if (!parsed.success) {
      for (const i of parsed.error.issues) next[i.path.join('.')] ??= i.message;
    }
    if (Object.keys(next).length || !parsed.success) {
      setErrors(next);
      setFormError('Lütfen işaretli alanları düzeltin.');
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      if (product) {
        await api<ProductDetail>(`/products/${product.id}`, { method: 'PUT', body: parsed.data });
        setDirty(false);
        toast.success('Ürün kaydedildi.');
        await onSaved?.();
      } else {
        const created = await api<ProductDetail>('/products', {
          method: 'POST',
          body: parsed.data,
        });
        setDirty(false);
        toast.success('Ürün eklendi. Şimdi görsel ekleyebilirsiniz.');
        router.replace(`/app/products/${created.id}`);
      }
    } catch (err) {
      setErrors(fieldErrors(err));
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!product) return;
    setDeleting(true);
    try {
      await api(`/products/${product.id}`, { method: 'DELETE' });
      setDirty(false);
      toast.success(`"${product.name}" silindi.`);
      router.replace('/app/products');
    } catch (err) {
      toast.error(errorMessage(err));
      setDeleting(false);
    }
  }

  const setVariant = (key: string, patch: Partial<VariantRow>) => {
    setDirty(true);
    setVariants((prev) =>
      prev.map((v) =>
        v.key === key ? { ...v, ...patch } : patch.isDefault ? { ...v, isDefault: false } : v,
      ),
    );
  };
  const moveVariant = (index: number, delta: -1 | 1) => {
    setDirty(true);
    setVariants((prev) => {
      const next = [...prev];
      const t = index + delta;
      if (t < 0 || t >= next.length) return prev;
      [next[index], next[t]] = [next[t]!, next[index]!];
      return next;
    });
  };

  const err = (k: string) => errors[k];
  const disabled = !canEdit;

  return (
    <form onSubmit={submit} noValidate>
      <fieldset disabled={disabled || saving} className="contents">
        <div className="rounded-card-lg border border-border bg-surface shadow-card">
          {formError ? (
            <div className="px-4 pt-5 sm:px-6">
              <Alert tone="danger">{formError}</Alert>
            </div>
          ) : null}

          <Section
            title="Temel bilgiler"
            description="QR menüde, POS'ta ve mutfak ekranında görünen bilgiler."
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Ürün adı" required error={err('name')}>
                <Input
                  value={name}
                  maxLength={160}
                  onChange={(e) => {
                    edit(setName)(e.target.value);
                    if (!slugTouched) setSlug(slugify(e.target.value));
                  }}
                />
              </FormField>
              <FormField
                label="Kısa ad"
                required
                hint="Bağlantılarda ve CSV eşleştirmede kullanılır."
                error={err('slug')}
              >
                <Input
                  value={slug}
                  maxLength={120}
                  className="font-mono"
                  onChange={(e) => {
                    setSlugTouched(true);
                    edit(setSlug)(e.target.value.toLowerCase());
                  }}
                />
              </FormField>
              <FormField label="Kategori" required error={err('categoryId')}>
                <Select value={categoryId} onChange={(e) => edit(setCategoryId)(e.target.value)}>
                  <option value="">Kategori seçin</option>
                  {(categories.data ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.parentId ? `— ${c.name}` : c.name}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField label="Hazırlama istasyonu" required error={err('stationType')}>
                <Select
                  value={stationType}
                  onChange={(e) => edit(setStationType)(e.target.value as typeof stationType)}
                >
                  {Object.entries(STATION_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </Select>
              </FormField>
            </div>
            <FormField label="Açıklama" optional error={err('description')}>
              <Textarea
                rows={3}
                maxLength={2000}
                value={description}
                onChange={(e) => edit(setDescription)(e.target.value)}
              />
            </FormField>
            <FormField
              label="Hazırlama süresi (dakika)"
              optional
              error={err('prepTimeMinutes')}
              className="sm:max-w-xs"
            >
              <Input
                inputMode="numeric"
                value={prepTime}
                onChange={(e) => edit(setPrepTime)(e.target.value)}
              />
            </FormField>
          </Section>

          <Section
            title="Fiyat ve vergi"
            description="Fiyatlar KDV dahildir. Değişiklik yalnızca yeni siparişlere uygulanır."
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                label="Satış fiyatı (₺)"
                required
                hint={
                  variants.length ? 'Varyant varken liste fiyatı olarak gösterilir.' : undefined
                }
                error={err('basePriceMinor')}
              >
                <Input
                  inputMode="decimal"
                  value={price}
                  placeholder="0,00"
                  onChange={(e) => edit(setPrice)(e.target.value)}
                />
              </FormField>
              <FormField label="KDV oranı (%)" required error={err('taxRateBps')}>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    inputMode="decimal"
                    value={taxPercent}
                    onChange={(e) => edit(setTaxPercent)(e.target.value)}
                    className="w-24"
                  />
                  <div className="flex flex-wrap gap-1">
                    {TAX_PRESETS.map((bps) => (
                      <button
                        key={bps}
                        type="button"
                        onClick={() => edit(setTaxPercent)(String(bps / 100))}
                        className="h-10 rounded-lg border border-border px-3 text-sm hover:bg-surface-muted"
                      >
                        %{bps / 100}
                      </button>
                    ))}
                  </div>
                </div>
              </FormField>
            </div>
            <p className="text-xs text-muted">
              Hangi KDV oranının uygulanacağı ürün türüne göre değişir; emin değilseniz mali
              müşavirinize danışın.
            </p>
          </Section>

          <Section
            title="Varyantlar"
            description="Aynı ürünün farklı boy veya porsiyonları (ör. Küçük / Büyük). Varyant varsa fiyat varyanttan gelir."
          >
            {err('variants') ? <p className="text-sm text-danger">{err('variants')}</p> : null}
            {variants.length ? (
              <div className="space-y-2">
                {variants.map((v, i) => (
                  <div key={v.key} className="rounded-xl border border-border p-3">
                    <div className="flex flex-wrap items-start gap-2">
                      <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[1fr_8rem_7rem]">
                        <FormField
                          label={<span className="sr-only">Varyant {i + 1} adı</span>}
                          error={err(`variants.${i}.name`)}
                        >
                          <Input
                            value={v.name}
                            placeholder="ör. Büyük"
                            maxLength={80}
                            onChange={(e) => setVariant(v.key, { name: e.target.value })}
                          />
                        </FormField>
                        <FormField
                          label={<span className="sr-only">Varyant {i + 1} fiyatı</span>}
                          error={err(`variants.${i}.priceMinor`)}
                        >
                          <Input
                            value={v.price}
                            placeholder="Fiyat ₺"
                            inputMode="decimal"
                            onChange={(e) => setVariant(v.key, { price: e.target.value })}
                          />
                        </FormField>
                        <FormField
                          label={<span className="sr-only">Varyant {i + 1} gramajı</span>}
                          error={err(`variants.${i}.weightGrams`)}
                        >
                          <Input
                            value={v.weight}
                            placeholder="Gram"
                            inputMode="numeric"
                            onChange={(e) => setVariant(v.key, { weight: e.target.value })}
                          />
                        </FormField>
                      </div>
                      <label className="flex h-10 items-center gap-2 text-sm">
                        <input
                          type="radio"
                          name="default-variant"
                          checked={v.isDefault}
                          onChange={() => setVariant(v.key, { isDefault: true })}
                          className="size-4 accent-[var(--orb-primary)]"
                        />
                        Varsayılan
                      </label>
                      <div className="flex">
                        <IconButton
                          label={`Varyant ${i + 1} yukarı`}
                          onClick={() => moveVariant(i, -1)}
                          className={i === 0 ? 'pointer-events-none opacity-30' : ''}
                        >
                          <ArrowUp className="size-4" aria-hidden />
                        </IconButton>
                        <IconButton
                          label={`Varyant ${i + 1} aşağı`}
                          onClick={() => moveVariant(i, 1)}
                          className={
                            i === variants.length - 1 ? 'pointer-events-none opacity-30' : ''
                          }
                        >
                          <ArrowDown className="size-4" aria-hidden />
                        </IconButton>
                        <IconButton
                          label={`Varyant ${i + 1} kaldır`}
                          onClick={() => {
                            setDirty(true);
                            setVariants((prev) => {
                              const rest = prev.filter((x) => x.key !== v.key);
                              if (v.isDefault && rest[0]) rest[0] = { ...rest[0], isDefault: true };
                              return rest;
                            });
                          }}
                        >
                          <Trash2 className="size-4" aria-hidden />
                        </IconButton>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted">Bu ürünün varyantı yok; tek fiyatla satılır.</p>
            )}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              icon={<Plus className="size-4" aria-hidden />}
              onClick={() => {
                setDirty(true);
                setVariants((prev) => [
                  ...prev,
                  { key: newKey(), name: '', price: '', weight: '', isDefault: prev.length === 0 },
                ]);
              }}
            >
              Varyant ekle
            </Button>
          </Section>

          <Section
            title="Ekstralar"
            description="Bu ürün siparişinde sunulacak ekstra ve seçim grupları."
          >
            {err('modifierGroupIds') ? (
              <p className="text-sm text-danger">{err('modifierGroupIds')}</p>
            ) : null}
            {groups.data?.length ? (
              <div className="grid gap-2 sm:grid-cols-2">
                {groups.data
                  .filter((g) => g.isActive || groupIds.includes(g.id))
                  .map((g) => (
                    <div
                      key={g.id}
                      className="rounded-xl border border-border p-3 has-[:checked]:border-primary/50 has-[:checked]:bg-primary/5"
                    >
                      <Checkbox
                        checked={groupIds.includes(g.id)}
                        label={g.name}
                        description={`${selectionRule(g)} · ${g.modifiers.filter((m) => m.isActive).length} seçenek`}
                        onChange={(e) =>
                          edit(setGroupIds)(
                            e.target.checked
                              ? [...groupIds, g.id]
                              : groupIds.filter((id) => id !== g.id),
                          )
                        }
                      />
                    </div>
                  ))}
              </div>
            ) : (
              <p className="text-sm text-muted">
                Henüz ekstra grubu yok. Ürünler › Ekstra grupları sekmesinden ekleyebilirsiniz.
              </p>
            )}
          </Section>

          <Section
            title="Porsiyon ve içerik"
            description="Gramaj, porsiyon ve içindekiler QR menüde müşteriye gösterilir."
          >
            <div className="grid gap-4 sm:grid-cols-3">
              <FormField label="Gramaj (g)" optional error={err('weightGrams')}>
                <Input
                  inputMode="numeric"
                  value={weight}
                  onChange={(e) => edit(setWeight)(e.target.value)}
                />
              </FormField>
              <FormField
                label="Porsiyon"
                optional
                hint="ör. 1 porsiyon, 2 kişilik"
                error={err('portionLabel')}
              >
                <Input
                  value={portionLabel}
                  maxLength={80}
                  onChange={(e) => edit(setPortionLabel)(e.target.value)}
                />
              </FormField>
              <FormField
                label="Servis ölçüsü"
                optional
                hint="ör. 330 ml"
                error={err('servingSize')}
              >
                <Input
                  value={servingSize}
                  maxLength={80}
                  onChange={(e) => edit(setServingSize)(e.target.value)}
                />
              </FormField>
            </div>
            <FormField label="İçindekiler (metin)" optional error={err('ingredientsText')}>
              <Textarea
                rows={2}
                maxLength={2000}
                value={ingredientsText}
                onChange={(e) => edit(setIngredientsText)(e.target.value)}
              />
            </FormField>
            <FormField
              label="Malzemeler"
              optional
              hint='"Çıkarılabilir" işaretli malzemeler müşteri tarafından siparişten çıkarılabilir (ör. soğansız).'
              error={err('ingredients')}
            >
              <div className="space-y-2">
                {ingredients.length ? (
                  <ul className="flex flex-wrap gap-2">
                    {ingredients.map((ing) => (
                      <li
                        key={ing.key}
                        className="flex items-center gap-2 rounded-full border border-border bg-surface-muted py-1 pl-3 pr-1 text-sm"
                      >
                        {ing.name}
                        <label className="flex items-center gap-1 text-xs text-muted">
                          <input
                            type="checkbox"
                            className="size-3.5 accent-[var(--orb-primary)]"
                            checked={ing.isRemovable}
                            onChange={(e) =>
                              edit(setIngredients)(
                                ingredients.map((x) =>
                                  x.key === ing.key ? { ...x, isRemovable: e.target.checked } : x,
                                ),
                              )
                            }
                          />
                          çıkarılabilir
                        </label>
                        <IconButton
                          label={`${ing.name} kaldır`}
                          onClick={() =>
                            edit(setIngredients)(ingredients.filter((x) => x.key !== ing.key))
                          }
                          className="size-7"
                        >
                          <Trash2 className="size-3.5" aria-hidden />
                        </IconButton>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <div className="flex gap-2">
                  <Input
                    value={newIngredient}
                    placeholder="Malzeme adı"
                    maxLength={120}
                    onChange={(e) => setNewIngredient(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const n = newIngredient.trim();
                        if (n) {
                          edit(setIngredients)([
                            ...ingredients,
                            { key: newKey(), name: n, isRemovable: false },
                          ]);
                          setNewIngredient('');
                        }
                      }
                    }}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      const n = newIngredient.trim();
                      if (!n) return;
                      edit(setIngredients)([
                        ...ingredients,
                        { key: newKey(), name: n, isRemovable: false },
                      ]);
                      setNewIngredient('');
                    }}
                  >
                    Ekle
                  </Button>
                </div>
              </div>
            </FormField>
          </Section>

          <Section
            title="Alerjenler"
            description='Yönetmelikte sayılan 14 alerjen. Doğruluğundan işletme sorumludur; emin olmadığınız ürünlerde "İçerebilir" seçin.'
          >
            {err('allergens') ? <p className="text-sm text-danger">{err('allergens')}</p> : null}
            {allergens.data ? (
              <div className="grid gap-2 2xl:grid-cols-2">
                {allergens.data.map((a) => {
                  const value = allergenMap[a.code] ?? 'none';
                  return (
                    <div
                      key={a.code}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border px-3 py-2"
                    >
                      <span className="text-sm">{a.nameTr}</span>
                      <Segmented
                        label={`${a.nameTr} durumu`}
                        value={value}
                        onChange={(v) => {
                          setDirty(true);
                          setAllergenMap((prev) => {
                            const next = { ...prev };
                            if (v === 'none') delete next[a.code];
                            else next[a.code] = v;
                            return next;
                          });
                        }}
                        options={[
                          { value: 'none', label: 'Yok' },
                          { value: 'contains', label: 'İçerir' },
                          { value: 'may_contain', label: 'İçerebilir' },
                        ]}
                      />
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-sm text-muted">Alerjen listesi yükleniyor…</p>
            )}
          </Section>

          <Section
            title="Besin değerleri"
            description='İsteğe bağlı. Bilinmeyen değerleri boş bırakın; menüde "bilgi yok" olarak gösterilir, 0 yazılmaz.'
          >
            <Switch
              checked={hasNutrition}
              onChange={edit(setHasNutrition)}
              label="Besin değerlerini göster"
            />
            {canRecipe ? (
              <div className="space-y-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  loading={fromRecipe.loading}
                  onClick={fillFromRecipe}
                >
                  Reçeteden hesapla
                </Button>
                <p className="text-xs text-muted">
                  Reçetedeki stok kartlarının besin değerleri ve alerjenleriyle porsiyon başına
                  hesaplar. Hesap tahminidir; etiket doğruluğundan işletme sorumludur.
                </p>
                {fromRecipe.note ? <Alert tone="info">{fromRecipe.note}</Alert> : null}
              </div>
            ) : null}
            {hasNutrition ? (
              <>
                <Segmented
                  label="Besin değeri tabanı"
                  value={basis}
                  onChange={edit(setBasis)}
                  options={[
                    { value: 'per_serving', label: 'Porsiyon başına' },
                    { value: 'per_100g', label: '100 g başına' },
                  ]}
                />
                <div className="grid gap-3 sm:grid-cols-4">
                  {NUTRITION_FIELDS.map(([k, label, unit]) => (
                    <FormField key={k} label={`${label} (${unit})`} error={err(`nutrition.${k}`)}>
                      <Input
                        inputMode="decimal"
                        value={nutrition[k]}
                        onChange={(e) => edit(setNutrition)({ ...nutrition, [k]: e.target.value })}
                      />
                    </FormField>
                  ))}
                </div>
              </>
            ) : null}
          </Section>

          <Section
            title="Durum"
            description="Şubeye özel stok ve satış durumu Menü Yönetimi ekranından ayarlanır."
          >
            <Switch
              checked={isActive}
              onChange={edit(setIsActive)}
              label="Menüde göster"
              description="Kapalıysa ürün hiçbir şubede satılmaz."
            />
            <FormField label="Genel stok durumu" className="sm:max-w-xs">
              <Select
                value={stockStatus}
                onChange={(e) => edit(setStockStatus)(e.target.value as typeof stockStatus)}
              >
                {Object.entries(STOCK_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </Select>
            </FormField>
          </Section>
        </div>
      </fieldset>

      <div className="mt-6 rounded-card-lg border border-border bg-surface p-4 shadow-card sm:p-6">
        <h2 className="mb-4 font-semibold">Görsel</h2>
        {product ? (
          <ImageUpload
            image={image}
            endpoint={`/products/${product.id}/image`}
            alt={product.name}
            disabled={disabled}
            onChange={setImage}
          />
        ) : (
          <p className="text-sm text-muted">Görsel, ürün kaydedildikten sonra eklenebilir.</p>
        )}
      </div>

      {canEdit ? (
        <div className="sticky bottom-0 z-10 mt-6 flex items-center justify-between gap-3 border-t border-border bg-background/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-card-lg sm:border">
          {product ? (
            <Button
              type="button"
              variant="danger"
              icon={<Trash2 className="size-4" aria-hidden />}
              onClick={() => setConfirmDelete(true)}
            >
              Ürünü sil
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                if (confirmDiscard(dirty)) router.push('/app/products');
              }}
            >
              Vazgeç
            </Button>
            <Button type="submit" loading={saving}>
              {product ? 'Değişiklikleri kaydet' : 'Ürünü kaydet'}
            </Button>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => void remove()}
        title="Ürün silinsin mi?"
        description="Ürün menülerden kaldırılır. Geçmiş siparişler ve raporlar etkilenmez."
        confirmLabel="Sil"
        tone="danger"
        loading={deleting}
      />
    </form>
  );
}
