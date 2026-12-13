'use client';

import { NavTabs } from '../../../../components/ui/data';
import { PageHeader } from '../../../../components/ui/layout';
import { useSession } from '../../../../components/session/session-provider';

export default function IntegrationsLayout({ children }: { children: React.ReactNode }) {
  const { can } = useSession();
  return (
    <>
      <PageHeader
        title="Entegrasyonlar"
        description="Yemek platformu ve online ödeme bağlantıları tek yerde. Bağlantılar burada kurulur; gelen siparişler Online Siparişler ekranında takip edilir."
      />
      <NavTabs
        tabs={[
          ...(can('delivery.manage')
            ? [{ href: '/app/integrations', label: 'Yemek platformları' }]
            : []),
          ...(can('tenant.settings.manage')
            ? [{ href: '/app/integrations/payments', label: 'Online ödeme (iyzico, PayTR)' }]
            : []),
        ]}
      />
      {children}
    </>
  );
}
