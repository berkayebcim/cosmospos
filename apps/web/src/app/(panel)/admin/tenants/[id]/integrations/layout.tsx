'use client';

import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMemo } from 'react';
import type { PlatformTenantDetail } from '@cosmospos/types';
import {
  IntegrationScopeProvider,
  type IntegrationScope,
} from '../../../../../../components/integrations/scope';
import { useSession } from '../../../../../../components/session/session-provider';
import { Alert } from '../../../../../../components/ui/alert';
import { NavTabs } from '../../../../../../components/ui/data';
import {
  ErrorState,
  ForbiddenState,
  PageHeader,
  Skeleton,
} from '../../../../../../components/ui/layout';
import { useApi } from '../../../../../../lib/use-api';

interface IntegrationsOverview {
  branches: { id: string; name: string }[];
  modules: string[];
  usable: boolean;
}

/** The platform administrator sets up one restaurant's integrations. */
export default function TenantIntegrationsLayout({ children }: { children: React.ReactNode }) {
  const { id } = useParams<{ id: string }>();
  const { can } = useSession();
  const allowed = can('platform.tenants.manage');
  const tenant = useApi<PlatformTenantDetail>(allowed ? `/platform/tenants/${id}` : null);
  const overview = useApi<IntegrationsOverview>(
    allowed ? `/platform/tenants/${id}/integrations` : null,
  );

  const scope = useMemo<IntegrationScope | null>(() => {
    if (!overview.data) return null;
    const modules = new Set(overview.data.modules);
    return {
      base: `/platform/tenants/${id}`,
      branches: overview.data.branches,
      // The administrator acts with integration permissions only (enforced by the API).
      can: (p) => p === 'tenant.settings.manage' || p === 'delivery.manage',
      hasModule: (k) => modules.has(k),
      platform: true,
    };
  }, [overview.data, id]);

  if (!allowed) return <ForbiddenState />;
  const root = `/admin/tenants/${id}/integrations`;
  const error = tenant.error ?? overview.error;

  return (
    <>
      <Link
        href={`/admin/tenants/${id}`}
        className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden /> Restoran ayrıntısı
      </Link>
      <PageHeader
        title={tenant.data ? `${tenant.data.name} · Entegrasyonlar` : 'Entegrasyonlar'}
        description="Bu restoranın yemek platformu, sanal POS ve yazar kasa bağlantılarını restoran adına kurarsınız. Anahtarlar şifreli saklanır, sonradan gösterilmez; her değişiklik sizin adınızla kayda geçer ve restoran kendi panelinde görür."
      />
      <NavTabs
        tabs={[
          { href: root, label: 'Yemek platformları' },
          { href: `${root}/payments`, label: 'Online ödeme (sanal POS)' },
          { href: `${root}/fiscal`, label: 'Yazar kasa (ÖKC)' },
        ]}
      />
      {error ? (
        <ErrorState
          message={error.message}
          onRetry={() => {
            void tenant.reload();
            void overview.reload();
          }}
        />
      ) : !scope ? (
        <Skeleton className="h-64 rounded-card-lg" />
      ) : (
        <>
          {!overview.data!.usable ? (
            <div className="mb-5">
              <Alert tone="warning" title="Restoranın aboneliği kullanılabilir değil">
                Askıdaki veya süresi dolmuş bir restoranda bağlantılar kaydedilir ama restoran
                aboneliği yeniden etkin olana dek çalışmaz.
              </Alert>
            </div>
          ) : null}
          <IntegrationScopeProvider value={scope}>{children}</IntegrationScopeProvider>
        </>
      )}
    </>
  );
}
