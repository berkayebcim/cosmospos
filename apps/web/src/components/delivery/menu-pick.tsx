'use client';

import { useMemo } from 'react';
import type { BranchMenu, ProductDetail } from '@cosmospos/types';
import { Select } from '../ui/form';
import { useApi } from '../../lib/use-api';
import { useIntegrationBase } from '../integrations/scope';

/** Active products of a branch menu, for mapping and manual platform orders. */
export function useMenuProducts(branchId: string) {
  const base = useIntegrationBase();
  const menu = useApi<BranchMenu>(`${base}/branches/${branchId}/menu`);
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
  const base = useIntegrationBase();
  const detail = useApi<ProductDetail>(`${base}/products/${productId}`);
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
