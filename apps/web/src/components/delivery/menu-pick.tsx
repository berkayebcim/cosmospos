'use client';

import { useMemo } from 'react';
import type { BranchMenu, ProductDetail } from '@cosmospos/types';
import { Select } from '../ui/form';
import { useApi } from '../../lib/use-api';

/** Active products of a branch menu, for mapping and manual platform orders. */
export function useMenuProducts(branchId: string) {
  const menu = useApi<BranchMenu>(`/branches/${branchId}/menu`);
  const products = useMemo(
    () =>
      (menu.data?.categories ?? [])
        .flatMap((c) => c.products)
        .filter((p) => p.isActive)
        .sort((a, b) => a.name.localeCompare(b.name, 'tr')),
    [menu.data],
  );
  return { menu, products };
}

export function VariantSelect({
  productId,
  value,
  onChange,
}: {
  productId: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const detail = useApi<ProductDetail>(`/products/${productId}`);
  return (
    <Select aria-label="Seçenek" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Seçenek</option>
      {(detail.data?.variants ?? [])
        .filter((v) => v.isActive)
        .map((v) => (
          <option key={v.id} value={v.id}>
            {v.name}
          </option>
        ))}
    </Select>
  );
}
