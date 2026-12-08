'use client';

import { useState } from 'react';
import { AuditLogList } from '../../../../components/audit/audit-log-list';
import { useSession } from '../../../../components/session/session-provider';
import { FilterBar, Segmented } from '../../../../components/ui/data';
import { ForbiddenState, PageHeader } from '../../../../components/ui/layout';
import { qs } from '../../../../lib/use-api';

type Scope = 'all' | 'platform';

export default function PlatformAuditLogsPage() {
  const { can } = useSession();
  const [scope, setScope] = useState<Scope>('all');
  if (!can('platform.tenants.manage')) return <ForbiddenState />;
  return (
    <>
      <PageHeader
        title="Denetim kayıtları"
        description="Tüm restoranlarda ve platform düzeyinde kaydedilen güvenlik ve yönetim işlemleri."
      />
      <AuditLogList
        showTenant
        path={`/platform/audit-logs${qs({ platformOnly: scope === 'platform' ? true : undefined })}`}
        filters={
          <FilterBar>
            <Segmented<Scope>
              label="Kapsam"
              value={scope}
              onChange={setScope}
              options={[
                { value: 'all', label: 'Tüm kayıtlar' },
                { value: 'platform', label: 'Yalnızca platform' },
              ]}
            />
          </FilterBar>
        }
      />
    </>
  );
}
