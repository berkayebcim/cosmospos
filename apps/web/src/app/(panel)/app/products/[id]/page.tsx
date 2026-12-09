'use client';

import { useParams } from 'next/navigation';
import type { ProductDetail } from '@cosmospos/types';
import { ProductEditor } from '../../../../../components/menu/product-editor';
import { useSession } from '../../../../../components/session/session-provider';
import {
  ErrorState,
  ForbiddenState,
  LoadingRows,
  PageHeader,
} from '../../../../../components/ui/layout';
import { formatDateTimeShort } from '../../../../../lib/format';
import { useApi } from '../../../../../lib/use-api';

export default function ProductPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useSession();
  const product = useApi<ProductDetail>(can('menu.view') ? `/products/${id}` : null);
  if (!can('menu.view')) return <ForbiddenState />;
  const p = product.data;
  return (
    <>
      <PageHeader
        title={p?.name ?? 'Ürün'}
        breadcrumbs={[{ label: 'Ürünler', href: '/app/products' }, { label: p?.name ?? '…' }]}
        meta={
          p ? (
            <span className="text-xs text-muted">
              {p.categoryName} · Son güncelleme {formatDateTimeShort(p.updatedAt)}
            </span>
          ) : null
        }
      />
      {product.error ? (
        <ErrorState message={product.error.message} onRetry={product.reload} />
      ) : !p ? (
        <div className="rounded-card-lg border border-border bg-surface px-6 py-4">
          <LoadingRows rows={8} />
        </div>
      ) : (
        // Keyed by updatedAt so a reload after saving resets the form state.
        <ProductEditor
          key={p.updatedAt}
          product={p}
          canEdit={can('product.edit', null)}
          onSaved={product.reload}
        />
      )}
    </>
  );
}
