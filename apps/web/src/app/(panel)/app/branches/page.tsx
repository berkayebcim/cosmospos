'use client';

import { Clock, MapPin, Pencil, Phone, Plus, Receipt, Store } from 'lucide-react';
import { useState } from 'react';
import type { BranchView, TenantProfile } from '@cosmospos/types';
import { useBranches } from '../../../../components/shell/branch-context';
import { useSession } from '../../../../components/session/session-provider';
import { StatusPill } from '../../../../components/ui/badge';
import { Button } from '../../../../components/ui/button';
import { EmptyState, ForbiddenState, PageHeader, Skeleton } from '../../../../components/ui/layout';
import { useToast } from '../../../../components/ui/overlay';
import { useApi } from '../../../../lib/use-api';
import { BranchDrawer, WEEKDAY_LABELS, WEEKDAY_SHORT } from './branch-drawer';

export default function BranchesPage() {
  const { can } = useSession();
  const { branches, loading, reload } = useBranches();
  const tenant = useApi<TenantProfile>('/tenant');
  const toast = useToast();
  const [editing, setEditing] = useState<BranchView | 'new' | null>(null);
  if (!can('branch.view')) return <ForbiddenState />;
  const usage = tenant.data?.usage.branches;
  const atLimit =
    usage?.limit !== null && usage !== undefined && usage.used >= (usage.limit ?? Infinity);

  return (
    <>
      <PageHeader
        title="Şubeler"
        description="Adres, vergi, çalışma saatleri ve şubeye özel operasyon ayarları."
        meta={
          usage ? (
            <span className="text-xs text-muted">
              Paket kullanımı: {usage.used} / {usage.limit ?? 'Sınırsız'} şube
            </span>
          ) : null
        }
        actions={
          can('branch.manage', null) ? (
            <Button
              icon={<Plus className="size-4" aria-hidden />}
              onClick={() => setEditing('new')}
              disabled={atLimit}
              title={atLimit ? 'Paketinizin şube limitine ulaşıldı' : undefined}
            >
              Şube ekle
            </Button>
          ) : null
        }
      />
      {loading && branches.length === 0 ? (
        <div className="grid gap-4 md:grid-cols-2">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-52 w-full rounded-card-lg" />
          ))}
        </div>
      ) : branches.length === 0 ? (
        <div className="rounded-card-lg border border-border bg-surface">
          <EmptyState
            icon={Store}
            title="Henüz şube yok"
            description="İlk şubenizi ekleyerek başlayın."
          />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {branches.map((b) => {
            const days = Object.keys(b.openingHours ?? {}) as (keyof typeof WEEKDAY_LABELS)[];
            return (
              <article
                key={b.id}
                className="flex flex-col rounded-card-lg border border-border bg-surface p-5 shadow-card transition hover:shadow-[var(--orb-shadow-md)]"
              >
                <header className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                      <Store className="size-5" aria-hidden />
                    </span>
                    <div className="min-w-0">
                      <h2 className="truncate font-semibold">{b.name}</h2>
                      <p className="truncate font-mono text-xs text-muted">/{b.slug}</p>
                    </div>
                  </div>
                  <StatusPill status={b.isActive ? 'active' : 'inactive'} />
                </header>
                <dl className="mt-5 grid flex-1 gap-3 text-sm">
                  <div className="flex gap-2.5">
                    <dt>
                      <MapPin className="mt-0.5 size-4 text-muted" aria-label="Adres" />
                    </dt>
                    <dd className="text-foreground/90">
                      {[b.addressLine, b.district, b.city].filter(Boolean).join(', ') || (
                        <span className="text-muted">Adres girilmedi</span>
                      )}
                    </dd>
                  </div>
                  <div className="flex gap-2.5">
                    <dt>
                      <Phone className="mt-0.5 size-4 text-muted" aria-label="Telefon" />
                    </dt>
                    <dd>{b.phone ?? <span className="text-muted">Telefon girilmedi</span>}</dd>
                  </div>
                  <div className="flex gap-2.5">
                    <dt>
                      <Receipt className="mt-0.5 size-4 text-muted" aria-label="Vergi" />
                    </dt>
                    <dd>
                      {b.taxNumber ? (
                        `${b.taxOffice ?? ''} · ${b.taxNumber}`
                      ) : (
                        <span className="text-muted">Vergi bilgisi girilmedi</span>
                      )}
                      <span className="text-muted">
                        {' '}
                        · Varsayılan KDV %{(b.defaultTaxRateBps / 100).toLocaleString('tr-TR')}
                      </span>
                    </dd>
                  </div>
                  <div className="flex gap-2.5">
                    <dt>
                      <Clock className="mt-0.5 size-4 text-muted" aria-label="Çalışma saatleri" />
                    </dt>
                    <dd>
                      {days.length ? (
                        <span className="flex flex-wrap gap-1">
                          {(Object.keys(WEEKDAY_LABELS) as (keyof typeof WEEKDAY_LABELS)[]).map(
                            (d) => (
                              <span
                                key={d}
                                title={
                                  b.openingHours[d]
                                    ?.map((i) => `${i.open}–${i.close}`)
                                    .join(', ') ?? 'Kapalı'
                                }
                                className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${b.openingHours[d]?.length ? 'bg-primary/10 text-primary' : 'bg-surface-muted text-muted line-through'}`}
                              >
                                {WEEKDAY_SHORT[d]}
                              </span>
                            ),
                          )}
                        </span>
                      ) : (
                        <span className="text-muted">Çalışma saatleri girilmedi</span>
                      )}
                    </dd>
                  </div>
                </dl>
                {can('branch.manage', b.id) ? (
                  <div className="mt-5 flex justify-end border-t border-border pt-4">
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={<Pencil className="size-4" aria-hidden />}
                      onClick={() => setEditing(b)}
                    >
                      Düzenle
                    </Button>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
      {editing ? (
        <BranchDrawer
          branch={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async (msg) => {
            setEditing(null);
            toast.success(msg);
            await Promise.all([reload(), tenant.reload()]);
          }}
        />
      ) : null}
    </>
  );
}
