'use client';

import { PageHeader } from '../../../../components/ui/layout';
import { NavTabs } from '../../../../components/ui/data';
import { useSession } from '../../../../components/session/session-provider';

export default function StaffLayout({ children }: { children: React.ReactNode }) {
  const { can } = useSession();
  return (
    <>
      <PageHeader
        title="Personel"
        description="Çalışan kartları, panel hesapları, roller ve şube atamaları."
      />
      <NavTabs
        tabs={[
          { href: '/app/staff', label: 'Personel kartları' },
          ...(can('employee.manage')
            ? [{ href: '/app/staff/accounts', label: 'Panel hesapları' }]
            : []),
        ]}
      />
      {children}
    </>
  );
}
