'use client';

import { ProductEditor } from '../../../../../components/menu/product-editor';
import { useSession } from '../../../../../components/session/session-provider';
import { ForbiddenState, PageHeader } from '../../../../../components/ui/layout';

export default function NewProductPage() {
  const { can } = useSession();
  if (!can('product.edit', null)) return <ForbiddenState />;
  return (
    <>
      <PageHeader
        title="Yeni ürün"
        breadcrumbs={[{ label: 'Ürünler', href: '/app/products' }, { label: 'Yeni ürün' }]}
      />
      <ProductEditor product={null} canEdit />
    </>
  );
}
