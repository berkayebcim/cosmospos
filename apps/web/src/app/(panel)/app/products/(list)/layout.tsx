'use client';

import { NavTabs } from '../../../../../components/ui/data';
import { PageHeader } from '../../../../../components/ui/layout';

export default function ProductsLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <PageHeader
        title="Ürünler"
        description="Fiyat, KDV, varyant, ekstra, alerjen ve besin bilgileri. Değişiklikler geçmiş siparişleri etkilemez."
      />
      <NavTabs
        tabs={[
          { href: '/app/products', label: 'Ürünler' },
          { href: '/app/products/modifiers', label: 'Ekstra grupları' },
        ]}
      />
      {children}
    </>
  );
}
