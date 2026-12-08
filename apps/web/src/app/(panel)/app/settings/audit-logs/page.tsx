'use client';

import { useState } from 'react';
import { AuditLogList } from '../../../../../components/audit/audit-log-list';
import { useSession } from '../../../../../components/session/session-provider';
import { FilterBar } from '../../../../../components/ui/data';
import { Select } from '../../../../../components/ui/form';
import { ForbiddenState } from '../../../../../components/ui/layout';
import { AUDIT_ENTITY_OPTIONS } from '../../../../../lib/audit';
import { qs } from '../../../../../lib/use-api';

export default function AuditLogsPage() {
  const { can } = useSession();
  const [entityType, setEntityType] = useState('');
  if (!can('audit.view')) return <ForbiddenState />;
  return (
    <AuditLogList
      path={`/audit-logs${qs({ entityType: entityType || undefined })}`}
      filters={
        <FilterBar>
          <Select
            aria-label="Kayıt türü"
            value={entityType}
            onChange={(e) => setEntityType(e.target.value)}
            className="sm:w-56"
          >
            <option value="">Tüm kayıt türleri</option>
            {AUDIT_ENTITY_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </FilterBar>
      }
    />
  );
}
