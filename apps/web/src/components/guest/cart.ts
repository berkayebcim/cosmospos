'use client';

import { useCallback, useEffect, useState } from 'react';
import type { PublicMenu } from '@orbitora/types';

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

const GUEST_KEY = 'orbitora:guest';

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

/** Cart kept per table in localStorage; lines for products no longer on the menu are dropped. */
export function useCart(token: string, menu: Pick<PublicMenu, 'products'> | null) {
  const storageKey = `orbitora:cart:${token}`;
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
    setLines((prev) =>
      prev.every((l) => available.has(l.productId))
        ? prev
        : prev.filter((l) => available.has(l.productId)),
    );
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
          l.key === key ? { ...l, quantity: Math.min(50, l.quantity + line.quantity) } : l,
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
