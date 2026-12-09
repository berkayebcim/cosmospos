'use client';

import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Circle,
  ShieldCheck,
  Store,
  UserRound,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type {
  EmployeeView,
  Paginated,
  ShiftView,
  TenantProfile,
  TenantUserView,
} from '@cosmospos/types';
import { useBranches } from '../../../components/shell/branch-context';
import { useSession } from '../../../components/session/session-provider';
import { UsageMeter } from '../../../components/ui/chart';
import { Card } from '../../../components/ui/card';
import { StatusPill } from '../../../components/ui/badge';
import {
  EmptyState,
  ErrorState,
  PageHeader,
  Skeleton,
  StatCard,
} from '../../../components/ui/layout';
import { api } from '../../../lib/auth-client';
import { cn } from '../../../lib/cn';
import { formatDate, formatTime } from '../../../lib/format';
import { errorMessage, useApi } from '../../../lib/use-api';

function greeting(date = new Date()) {
  const h = date.getHours();
  return h < 6 ? 'İyi geceler' : h < 12 ? 'Günaydın' : h < 18 ? 'İyi günler' : 'İyi akşamlar';
}

export function Overview() {
  const { me, can } = useSession();
  const { branches, selected, current } = useBranches();
  const tenant = useApi<TenantProfile>('/tenant');
  const employees = useApi<Paginated<EmployeeView>>(
    can('employee.view') ? '/employees?pageSize=1&active=true' : null,
  );
  const users = useApi<TenantUserView[]>(can('employee.manage') ? '/users' : null);
  const [shifts, setShifts] = useState<ShiftView[] | null>(null);
  const [shiftError, setShiftError] = useState<string | null>(null);

  // Today's shifts for the selected branch (or every visible branch).
  useEffect(() => {
    if (!can('shift.view') || branches.length === 0) return;
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start.getTime() + 86_400_000);
    const targets =
      selected === 'all' ? branches.slice(0, 10) : branches.filter((b) => b.id === selected);
    setShifts(null);
    Promise.all(
      targets.map((b) =>
        api<ShiftView[]>(
          `/shifts?branchId=${b.id}&from=${start.toISOString()}&to=${end.toISOString()}`,
        ),
      ),
    )
      .then((lists) =>
        setShifts(
          lists
            .flat()
            .filter((s) => s.status !== 'cancelled')
            .sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
        ),
      )
      .catch((err) => setShiftError(errorMessage(err)));
  }, [branches, selected, can]);

  const firstName = me.user.fullName.split(' ')[0];
  const t = tenant.data;
  const branchName = (id: string) => branches.find((b) => b.id === id)?.name ?? '';

  const setup = t
    ? [
        {
          done: branches.some((b) => b.taxNumber && b.addressLine),
          label: 'Şube adresi ve vergi bilgileri',
          href: '/app/branches',
          show: can('branch.manage'),
        },
        {
          done: branches.some((b) => Object.keys(b.openingHours ?? {}).length > 0),
          label: 'Çalışma saatleri',
          href: '/app/branches',
          show: can('branch.manage'),
        },
        {
          done: (employees.data?.total ?? 0) > 0,
          label: 'Personel kartları',
          href: '/app/staff',
          show: can('employee.manage'),
        },
        {
          done: (users.data?.length ?? 0) > 1,
          label: 'Ekip arkadaşlarını davet etme',
          href: '/app/staff/accounts',
          show: can('employee.manage'),
        },
        {
          done: me.user.mfaEnabled,
          label: 'Hesabınızda iki adımlı doğrulama',
          href: '/account#security',
          show: true,
        },
      ].filter((s) => s.show)
    : [];
  const doneCount = setup.filter((s) => s.done).length;

  return (
    <>
      <PageHeader
        title={`${greeting()}, ${firstName}`}
        description={
          current
            ? `${current.name} şubesinin bugünkü durumu.`
            : `${me.tenant?.name ?? ''} işletmesinin genel görünümü.`
        }
      />

      {tenant.error ? (
        <Card>
          <ErrorState message={tenant.error.message} onRetry={tenant.reload} />
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Şubeler"
            icon={Store}
            loading={!t}
            value={t?.usage.branches.used}
            hint={t ? `${branches.filter((b) => b.isActive).length} aktif` : undefined}
          />
          <StatCard
            label="Aktif personel"
            icon={Users}
            tone="info"
            loading={!t}
            value={t?.usage.activeEmployees}
            hint="Personel kartı olan çalışanlar"
          />
          <StatCard
            label="Kullanıcı hesapları"
            icon={UserRound}
            tone="success"
            loading={!t}
            value={t?.usage.users.used}
            hint="Panele giriş yapabilenler"
          />
          {can('shift.view') ? (
            <StatCard
              label="Bugünkü vardiyalar"
              icon={CalendarClock}
              tone="warning"
              loading={shifts === null && !shiftError}
              value={shifts?.length ?? '—'}
              hint={
                shifts
                  ? `${shifts.filter((s) => s.status === 'active').length} kişi şu an vardiyada`
                  : undefined
              }
            />
          ) : null}
        </div>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-3">
          {can('shift.view') ? (
            <Card
              title="Bugünün vardiyaları"
              description={formatDate(new Date())}
              actions={
                <Link
                  href="/app/shifts"
                  className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
                >
                  Vardiya planı <ArrowRight className="size-4" aria-hidden />
                </Link>
              }
            >
              {shiftError ? (
                <ErrorState message={shiftError} />
              ) : shifts === null ? (
                <div className="space-y-3">
                  {[0, 1, 2].map((i) => (
                    <Skeleton key={i} className="h-12 w-full" />
                  ))}
                </div>
              ) : shifts.length === 0 ? (
                <EmptyState
                  icon={CalendarClock}
                  title="Bugün planlanmış vardiya yok"
                  description="Haftalık planı oluşturduğunuzda ekip burada saat sırasıyla görünür."
                  action={
                    can('shift.manage') ? (
                      <Link
                        href="/app/shifts"
                        className="text-sm font-medium text-primary hover:underline"
                      >
                        Vardiya planla
                      </Link>
                    ) : undefined
                  }
                />
              ) : (
                <ul className="-my-2 divide-y divide-border">
                  {shifts.slice(0, 8).map((s) => (
                    <li key={s.id} className="flex items-center gap-4 py-3">
                      <span className="w-24 shrink-0 text-sm font-medium tabular-nums">
                        {formatTime(s.startsAt)}–{formatTime(s.endsAt)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">
                          {s.employee.firstName} {s.employee.lastName}
                        </span>
                        <span className="block truncate text-xs text-muted">
                          {[s.employee.position, selected === 'all' ? branchName(s.branchId) : null]
                            .filter(Boolean)
                            .join(' · ') || '—'}
                        </span>
                      </span>
                      <StatusPill
                        status={s.status}
                        label={s.status === 'active' ? 'Vardiyada' : undefined}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ) : null}

          {setup.length ? (
            <Card
              title="Kurulum"
              description={`${doneCount} / ${setup.length} adım tamamlandı`}
              actions={
                <div className="h-2 w-28 overflow-hidden rounded-full bg-surface-muted" aria-hidden>
                  <div
                    className="h-full rounded-full bg-primary transition-[width] duration-500"
                    style={{ width: `${(doneCount / setup.length) * 100}%` }}
                  />
                </div>
              }
            >
              <ul className="-my-1 space-y-1">
                {setup.map((s) => (
                  <li key={s.label}>
                    <Link
                      href={s.href}
                      className="group flex min-h-11 items-center gap-3 rounded-lg px-2 text-sm transition hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      {s.done ? (
                        <CheckCircle2
                          className="size-5 shrink-0 text-success"
                          aria-label="Tamamlandı"
                        />
                      ) : (
                        <Circle className="size-5 shrink-0 text-border" aria-label="Bekliyor" />
                      )}
                      <span
                        className={cn(
                          'flex-1',
                          s.done ? 'text-muted line-through decoration-border' : 'font-medium',
                        )}
                      >
                        {s.label}
                      </span>
                      <ArrowRight
                        className="size-4 text-muted opacity-0 transition group-hover:opacity-100"
                        aria-hidden
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </div>

        <div className="space-y-6 lg:col-span-2">
          <Card title="Paket ve kullanım">
            {!t ? (
              <div className="space-y-4">
                <Skeleton className="h-6 w-32" />
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : (
              <div className="space-y-5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-lg font-semibold">
                      {t.subscription?.plan.name ?? 'Paket yok'}
                    </p>
                    {t.subscription?.trialEndsAt && t.subscription.status === 'trialing' ? (
                      <p className="text-xs text-muted">
                        Deneme süresi {formatDate(t.subscription.trialEndsAt)} tarihinde bitiyor
                      </p>
                    ) : t.subscription?.currentPeriodEnd ? (
                      <p className="text-xs text-muted">
                        Dönem sonu: {formatDate(t.subscription.currentPeriodEnd)}
                      </p>
                    ) : null}
                  </div>
                  {t.subscription ? <StatusPill status={t.subscription.status} /> : null}
                </div>
                <UsageMeter
                  label="Şube"
                  used={t.usage.branches.used}
                  limit={t.usage.branches.limit}
                />
                <UsageMeter
                  label="Kullanıcı"
                  used={t.usage.users.used}
                  limit={t.usage.users.limit}
                />
              </div>
            )}
          </Card>
          <Card>
            <div className="flex gap-4">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                <ShieldCheck className="size-5" aria-hidden />
              </span>
              <div className="space-y-1">
                <p className="text-sm font-semibold">Verileriniz yalnızca işletmenize ait</p>
                <p className="text-xs leading-relaxed text-muted">
                  Galaxy&apos;s Code destek ekibi verilerinizi ancak sizin onayladığınız, süreli bir
                  destek erişimiyle görebilir. Her erişim denetim kayıtlarına yazılır.
                </p>
                {can('tenant.settings.manage') ? (
                  <Link
                    href="/app/settings/support-access"
                    className="inline-flex items-center gap-1 pt-1 text-xs font-medium text-primary hover:underline"
                  >
                    Destek erişimlerini yönet <ArrowRight className="size-3.5" aria-hidden />
                  </Link>
                ) : null}
              </div>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
