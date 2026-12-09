'use client';

import { useCallback, useEffect, useState } from 'react';
import type { PublicMenu } from '@cosmospos/types';

export interface CartLine {
  key: string;
  productId: string;
  name: string;
  variantId: string | null;
  variantName: string | null;
  modifierIds: string[];
  modifierNames: string[];
  removedIngredientIds: string[];
  removedNames: string[];
  quantity: number;
  note: string | null;
  /** Display only; the server prices the order. */
  unitMinor: number;
}

const GUEST_KEY = 'cosmospos:guest';

/** Random per-device id so a guest can follow their own orders. No personal data. */
export function guestKey(): string {
  let key = localStorage.getItem(GUEST_KEY);
  if (!key || !/^[A-Za-z0-9_-]{16,64}$/.test(key)) {
    const bytes = crypto.getRandomValues(new Uint8Array(18));
    key = btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    localStorage.setItem(GUEST_KEY, key);
  }
  return key;
}

/** Same product with the same choices merges into one line. */
export const lineKey = (
  l: Pick<CartLine, 'productId' | 'variantId' | 'modifierIds' | 'removedIngredientIds' | 'note'>,
) =>
  [
    l.productId,
    l.variantId ?? '',
    [...l.modifierIds].sort().join('.'),
    [...l.removedIngredientIds].sort().join('.'),
    l.note ?? '',
  ].join('|');

/** Unit price on the current menu (campaign and extras included); null when the choice is gone. */
export function menuUnitMinor(
  line: Pick<CartLine, 'productId' | 'variantId' | 'modifierIds'>,
  products: PublicMenu['products'],
): number | null {
  const p = products.find((x) => x.id === line.productId);
  if (!p) return null;
  const variant = p.variants.find((v) => v.id === line.variantId);
  if (line.variantId && !variant) return null;
  const extras = p.modifierGroups
    .flatMap((g) => g.modifiers)
    .filter((m) => line.modifierIds.includes(m.id))
    .reduce((n, m) => n + m.priceDeltaMinor, 0);
  return (variant?.priceMinor ?? p.priceMinor) + extras;
}

/** Cart kept per table in localStorage; lines for products no longer on the
 * menu are dropped and prices follow the menu (a campaign may start or end meanwhile). */
export function useCart(token: string, menu: Pick<PublicMenu, 'products'> | null) {
  const storageKey = `cosmospos:cart:${token}`;
  const [lines, setLines] = useState<CartLine[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      setLines(raw ? (JSON.parse(raw) as CartLine[]) : []);
    } catch {
      setLines([]);
    }
    setLoaded(true);
  }, [storageKey]);

  useEffect(() => {
    if (!menu || !loaded) return;
    const available = new Set(
      menu.products.filter((p) => p.stockStatus !== 'out_of_stock').map((p) => p.id),
    );
    setLines((prev) => {
      const next = prev
        .filter((l) => available.has(l.productId))
        .map((l) => {
          const unitMinor = menuUnitMinor(l, menu.products);
          return unitMinor === null || unitMinor === l.unitMinor ? l : { ...l, unitMinor };
        });
      return next.length === prev.length && next.every((l, i) => l === prev[i]) ? prev : next;
    });
  }, [menu, loaded]);

  useEffect(() => {
    if (loaded) localStorage.setItem(storageKey, JSON.stringify(lines));
  }, [lines, loaded, storageKey]);

  const add = useCallback((line: Omit<CartLine, 'key'>) => {
    const key = lineKey(line);
    setLines((prev) => {
      const found = prev.find((l) => l.key === key);
      if (found)
        return prev.map((l) =>
          l.key === key
            ? {
                ...l,
                unitMinor: line.unitMinor,
                quantity: Math.min(50, l.quantity + line.quantity),
              }
            : l,
        );
      return [...prev, { ...line, key }];
    });
  }, []);
  const setQuantity = useCallback((key: string, quantity: number) => {
    setLines((prev) =>
      quantity <= 0
        ? prev.filter((l) => l.key !== key)
        : prev.map((l) => (l.key === key ? { ...l, quantity } : l)),
    );
  }, []);
  const clear = useCallback(() => setLines([]), []);

  const count = lines.reduce((n, l) => n + l.quantity, 0);
  const totalMinor = lines.reduce((n, l) => n + l.unitMinor * l.quantity, 0);
  return { lines, add, setQuantity, clear, count, totalMinor };
}
