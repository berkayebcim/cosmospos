'use client';

import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { InventoryItemView, RecipeDetail } from '@cosmospos/types';
import { Button } from '../ui/button';
import { FormField, Input, Select } from '../ui/form';
import { Drawer, useToast } from '../ui/overlay';
import { LoadingRows } from '../ui/layout';
import { api } from '../../lib/auth-client';
import { formatMoney } from '../../lib/money';
import { parseQty, qtyToInput, UNIT_SHORT } from '../../lib/stock';
import { errorMessage, useApi } from '../../lib/use-api';

interface Line {
  inventoryItemId: string;
  quantity: string;
}

/** Edits the recipe of one product (generic or per variant) and its extras' stock usage. */
export function RecipeDrawer({
  productId,
  editable,
  onClose,
  onSaved,
}: {
  productId: string | null;
  editable: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const detail = useApi<RecipeDetail>(productId ? `/products/${productId}/recipe` : null);
  const items = useApi<InventoryItemView[]>(productId ? '/inventory-items' : null);
  const [variantId, setVariantId] = useState<string>('');
  const [lines, setLines] = useState<Line[]>([]);
  const [mods, setMods] = useState<Record<string, Line>>({});
  const [saving, setSaving] = useState(false);
  const d = detail.data;

  useEffect(() => {
    if (!d || d.product.id !== productId) return;
    const r = d.recipes.find((x) => (x.variantId ?? '') === variantId);
    setLines(
      r
        ? r.items.map((i) => ({
            inventoryItemId: i.inventoryItemId,
            quantity: qtyToInput(i.quantity),
          }))
        : [],
    );
    setMods(
      Object.fromEntries(
        d.modifiers.map((m) => [
          m.id,
          {
            inventoryItemId: m.inventoryItemId ?? '',
            quantity: m.inventoryQuantity === null ? '' : qtyToInput(m.inventoryQuantity),
          },
        ]),
      ),
    );
  }, [d, productId, variantId]);
  useEffect(() => setVariantId(''), [productId]);

  const byId = useMemo(() => new Map((items.data ?? []).map((i) => [i.id, i])), [items.data]);
  const cost = lines.reduce((s, l) => {
    const it = byId.get(l.inventoryItemId);
    const q = parseQty(l.quantity);
    return it && q ? s + q * it.unitCostMinor : s;
  }, 0);
  const price = d
    ? variantId
      ? (d.variants.find((v) => v.id === variantId)?.priceMinor ?? d.product.priceMinor)
      : d.product.priceMinor
    : 0;

  const save = async () => {
    const parsed = lines
      .filter((l) => l.inventoryItemId)
      .map((l) => ({ inventoryItemId: l.inventoryItemId, quantity: parseQty(l.quantity) }));
    if (parsed.some((l) => !l.quantity)) {
      toast.error('Her satıra sıfırdan büyük bir miktar girin (en fazla 3 ondalık).');
      return;
    }
    const modifiers = Object.entries(mods).map(([modifierId, m]) => {
      const q = m.inventoryItemId ? parseQty(m.quantity) : null;
      return {
        modifierId,
        inventoryItemId: m.inventoryItemId && q ? m.inventoryItemId : null,
        inventoryQuantity: m.inventoryItemId && q ? q : null,
      };
    });
    setSaving(true);
    try {
      await api(`/products/${productId}/recipe`, {
        method: 'PUT',
        body: { variantId: variantId || null, items: parsed, modifiers },
      });
      toast.success(parsed.length ? 'Reçete kaydedildi.' : 'Reçete kaldırıldı.');
      onSaved();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const usable = (items.data ?? []).filter((i) => i.isActive);

  return (
    <Drawer
      open={productId !== null}
      onClose={onClose}
      title={d ? `Reçete · ${d.product.name}` : 'Reçete'}
      description="Bir porsiyonda kullanılan malzemeler. Satışta stoktan bu miktarlar düşer; çıkarılan malzeme (ör. soğansız) düşülmez."
      footer={
        editable ? (
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Vazgeç
            </Button>
            <Button loading={saving} onClick={save} disabled={!d}>
              Kaydet
            </Button>
          </div>
        ) : undefined
      }
    >
      {!d || !items.data ? (
        <LoadingRows rows={5} />
      ) : (
        <div className="space-y-6">
          {d.variants.length > 0 ? (
            <FormField
              label="Reçete"
              hint="Varyantın kendi reçetesi yoksa genel reçete kullanılır."
            >
              <Select value={variantId} onChange={(e) => setVariantId(e.target.value)}>
                <option value="">Genel (tüm varyantlar)</option>
                {d.variants.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                    {d.recipes.some((r) => r.variantId === v.id) ? ' · reçeteli' : ''}
                  </option>
                ))}
              </Select>
            </FormField>
          ) : null}

          <section>
            <h3 className="mb-2 text-sm font-semibold">Malzemeler</h3>
            {usable.length === 0 ? (
              <p className="text-sm text-muted">Önce Stok sayfasından stok kartı ekleyin.</p>
            ) : (
              <ul className="space-y-2">
                {lines.map((l, i) => {
                  const it = byId.get(l.inventoryItemId);
                  return (
                    <li key={i} className="flex items-center gap-2">
                      <Select
                        aria-label="Malzeme"
                        disabled={!editable}
                        value={l.inventoryItemId}
                        onChange={(e) =>
                          setLines((ls) =>
                            ls.map((x, j) =>
                              j === i ? { ...x, inventoryItemId: e.target.value } : x,
                            ),
                          )
                        }
                        className="min-w-0 flex-1"
                      >
                        <option value="">Seçin</option>
                        {usable
                          .filter(
                            (u) =>
                              u.id === l.inventoryItemId ||
                              !lines.some((x) => x.inventoryItemId === u.id),
                          )
                          .map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name}
                            </option>
                          ))}
                      </Select>
                      <Input
                        aria-label="Miktar"
                        inputMode="decimal"
                        disabled={!editable}
                        value={l.quantity}
                        onChange={(e) =>
                          setLines((ls) =>
                            ls.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)),
                          )
                        }
                        className="w-24"
                      />
                      <span className="w-10 text-sm text-muted">
                        {it ? UNIT_SHORT[it.unit] : ''}
                      </span>
                      {editable ? (
                        <button
                          type="button"
                          aria-label="Satırı sil"
                          onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}
                          className="inline-flex size-9 cursor-pointer items-center justify-center rounded-md text-muted hover:bg-danger/10 hover:text-danger"
                        >
                          <Trash2 className="size-4" aria-hidden />
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
            {editable && usable.length > lines.length ? (
              <Button
                variant="ghost"
                size="sm"
                className="mt-2"
                icon={<Plus className="size-4" aria-hidden />}
                onClick={() => setLines((ls) => [...ls, { inventoryItemId: '', quantity: '' }])}
              >
                Malzeme ekle
              </Button>
            ) : null}
            <dl className="mt-4 grid grid-cols-3 gap-3 rounded-xl bg-surface-muted p-3 text-sm">
              <div>
                <dt className="text-muted">Maliyet</dt>
                <dd className="font-semibold tabular-nums">{formatMoney(Math.round(cost))}</dd>
              </div>
              <div>
                <dt className="text-muted">Satış fiyatı</dt>
                <dd className="font-semibold tabular-nums">{formatMoney(price)}</dd>
              </div>
              <div>
                <dt className="text-muted">Maliyet oranı</dt>
                <dd
                  className={`font-semibold tabular-nums ${price && cost / price > 0.4 ? 'text-warning' : ''}`}
                >
                  {price
                    ? `%${((cost / price) * 100).toLocaleString('tr-TR', { maximumFractionDigits: 1 })}`
                    : '—'}
                </dd>
              </div>
            </dl>
          </section>

          {d.modifiers.length > 0 ? (
            <section>
              <h3 className="mb-1 text-sm font-semibold">Ekstraların stok kullanımı</h3>
              <p className="mb-3 text-xs text-muted">
                Seçilen her ekstra için düşülecek malzeme (ekstra grubu diğer ürünlerde de aynıdır).
              </p>
              <ul className="space-y-2">
                {d.modifiers.map((m) => {
                  const v = mods[m.id] ?? { inventoryItemId: '', quantity: '' };
                  const it = byId.get(v.inventoryItemId);
                  return (
                    <li key={m.id} className="flex flex-wrap items-center gap-2">
                      <span className="w-full text-sm sm:w-36">
                        {m.name} <span className="text-xs text-muted">· {m.group}</span>
                      </span>
                      <Select
                        aria-label={`${m.name} malzemesi`}
                        disabled={!editable}
                        value={v.inventoryItemId}
                        onChange={(e) =>
                          setMods((s) => ({
                            ...s,
                            [m.id]: { ...v, inventoryItemId: e.target.value },
                          }))
                        }
                        className="min-w-0 flex-1"
                      >
                        <option value="">Stok düşülmez</option>
                        {usable.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name}
                          </option>
                        ))}
                      </Select>
                      <Input
                        aria-label={`${m.name} miktarı`}
                        inputMode="decimal"
                        disabled={!editable || !v.inventoryItemId}
                        value={v.quantity}
                        onChange={(e) =>
                          setMods((s) => ({ ...s, [m.id]: { ...v, quantity: e.target.value } }))
                        }
                        className="w-24"
                      />
                      <span className="w-10 text-sm text-muted">
                        {it ? UNIT_SHORT[it.unit] : ''}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
        </div>
      )}
    </Drawer>
  );
}
