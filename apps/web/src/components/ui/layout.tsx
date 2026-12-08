import type { LucideIcon } from 'lucide-react';
import { AlertTriangle, Lock, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { Button } from './button';

export function PageHeader({
  title,
  description,
  actions,
  breadcrumbs,
  meta,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  breadcrumbs?: { label: string; href?: string }[];
  meta?: ReactNode;
}) {
  return (
    <header className="mb-6 space-y-3 sm:mb-8">
      {breadcrumbs?.length ? (
        <nav aria-label="Konum">
          <ol className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
            {breadcrumbs.map((b, i) => (
              <li key={`${b.label}-${i}`} className="flex items-center gap-1.5">
                {i > 0 ? <span aria-hidden>/</span> : null}
                {b.href ? (
                  <Link
                    href={b.href}
                    className="rounded transition hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    {b.label}
                  </Link>
                ) : (
                  <span aria-current="page" className="text-foreground/80">
                    {b.label}
                  </span>
                )}
              </li>
            ))}
          </ol>
        </nav>
      ) : null}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-[28px]">
            {title}
          </h1>
          {description ? (
            <p className="max-w-2xl text-sm leading-relaxed text-muted">{description}</p>
          ) : null}
          {meta ? <div className="flex flex-wrap items-center gap-2 pt-1">{meta}</div> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </header>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = 'primary',
  loading,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: LucideIcon;
  tone?: 'primary' | 'info' | 'warning' | 'danger' | 'success';
  loading?: boolean;
}) {
  const tones = {
    primary: 'bg-primary/10 text-primary',
    info: 'bg-info/10 text-info',
    warning:
      'bg-warning/15 text-[color-mix(in_srgb,var(--orb-warning)_70%,var(--orb-text-primary))]',
    danger: 'bg-danger/10 text-danger',
    success: 'bg-success/10 text-success',
  };
  return (
    <div className="rounded-card-lg border border-border bg-surface p-5 shadow-card">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-muted">{label}</p>
        {Icon ? (
          <span className={cn('grid size-9 place-items-center rounded-lg', tones[tone])}>
            <Icon className="size-[18px]" aria-hidden />
          </span>
        ) : null}
      </div>
      {loading ? (
        <Skeleton className="mt-3 h-8 w-20" />
      ) : (
        <p className="mt-2 text-[28px] font-semibold tabular-nums tracking-tight text-foreground">
          {value}
        </p>
      )}
      {hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-md bg-surface-muted', className)} aria-hidden />;
}

/** Placeholder for a loading list or card body; announced once to screen readers. */
export function LoadingRows({ rows = 5 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Yükleniyor" className="space-y-3 py-2">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4">
          <Skeleton className="size-9 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-1/3" />
            <Skeleton className="h-3 w-1/5" />
          </div>
          <Skeleton className="h-6 w-16 rounded-full" />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center px-6 py-12 text-center', className)}>
      <span className="grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary">
        <Icon className="size-6" aria-hidden />
      </span>
      <h3 className="mt-4 text-base font-semibold text-foreground">{title}</h3>
      {description ? (
        <p className="mt-1 max-w-sm text-sm leading-relaxed text-muted">{description}</p>
      ) : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  title = 'Veriler yüklenemedi',
  message,
  onRetry,
}: {
  title?: string;
  message?: string;
  onRetry?: () => void;
}) {
  return (
    <div role="alert" className="flex flex-col items-center px-6 py-12 text-center">
      <span className="grid size-12 place-items-center rounded-2xl bg-danger/10 text-danger">
        <AlertTriangle className="size-6" aria-hidden />
      </span>
      <h3 className="mt-4 text-base font-semibold text-foreground">{title}</h3>
      {message ? <p className="mt-1 max-w-sm text-sm text-muted">{message}</p> : null}
      {onRetry ? (
        <Button
          variant="secondary"
          className="mt-5"
          onClick={onRetry}
          icon={<RefreshCw className="size-4" aria-hidden />}
        >
          Tekrar dene
        </Button>
      ) : null}
    </div>
  );
}

export function ForbiddenState({ message }: { message?: string }) {
  return (
    <div className="flex flex-col items-center px-6 py-16 text-center">
      <span className="grid size-12 place-items-center rounded-2xl bg-surface-muted text-muted">
        <Lock className="size-6" aria-hidden />
      </span>
      <h3 className="mt-4 text-base font-semibold text-foreground">
        Bu sayfayı görüntüleme yetkiniz yok
      </h3>
      <p className="mt-1 max-w-sm text-sm text-muted">
        {message ?? 'Erişim gerekiyorsa işletme yöneticinizden rolünüzü güncellemesini isteyin.'}
      </p>
    </div>
  );
}

/** Term/value pairs for detail views. */
export function DescriptionList({
  items,
  columns = 2,
}: {
  items: { term: string; value: ReactNode }[];
  columns?: 1 | 2 | 3;
}) {
  const cols = { 1: '', 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-2 lg:grid-cols-3' }[columns];
  return (
    <dl className={cn('grid gap-x-6 gap-y-4', cols)}>
      {items.map((i) => (
        <div key={i.term} className="min-w-0">
          <dt className="text-xs font-medium uppercase tracking-wide text-muted">{i.term}</dt>
          <dd className="mt-1 break-words text-sm text-foreground">{i.value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded border border-border bg-surface-muted px-1.5 py-0.5 font-mono text-[11px] text-muted">
      {children}
    </kbd>
  );
}

export function Avatar({ name, className }: { name: string; className?: string }) {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toLocaleUpperCase('tr-TR'))
    .join('');
  return (
    <span
      aria-hidden
      className={cn(
        'grid size-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-primary/20 to-info/20 text-xs font-semibold text-foreground ring-1 ring-inset ring-border',
        className,
      )}
    >
      {letters || '?'}
    </span>
  );
}
