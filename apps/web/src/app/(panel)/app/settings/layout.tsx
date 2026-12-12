'use client';

import { NavTabs } from '../../../../components/ui/data';
import { PageHeader } from '../../../../components/ui/layout';
import { useSession } from '../../../../components/session/session-provider';

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const { can } = useSession();
  return (
    <>
      <PageHeader
        title="Ayarlar"
        description="İşletme bilgileri, roller, destek erişimi ve denetim kayıtları."
      />
      <NavTabs
        tabs={[
          { href: '/app/settings', label: 'İşletme' },
          ...(can('role.manage')
            ? [{ href: '/app/settings/roles', label: 'Roller ve yetkiler' }]
            : []),
          ...(can('tenant.settings.manage')
            ? [
                { href: '/app/settings/payments', label: 'Online ödeme' },
                { href: '/app/settings/support-access', label: 'Destek erişimi' },
              ]
            : []),
          ...(can('audit.view')
            ? [{ href: '/app/settings/audit-logs', label: 'Denetim kayıtları' }]
            : []),
        ]}
      />
      {children}
    </>
  );
}
