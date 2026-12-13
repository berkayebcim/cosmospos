'use client';

import type { LucideIcon } from 'lucide-react';
import { cn } from '../../lib/cn';
import { Skeleton } from '../ui/layout';

const TONES = {
  primary: 'bg-primary/10 text-primary',
  success: 'bg-success/10 text-success',
  warning: 'bg-warning/15 text-[color-mix(in_srgb,var(--orb-warning)_70%,var(--orb-text-primary))]',
  info: 'bg-info/10 text-info',
  neutral: 'bg-surface-muted text-muted',
} as const;

/** A count that doubles as a quick filter: pressing it narrows the list below. */
export function FilterStat({
  label,
  value,
  hint,
  icon: Icon,
  tone = 'primary',
  active,
  onClick,
}: {
  label: string;
  value: number | null;
  hint?: string;
  icon: LucideIcon;
  tone?: keyof typeof TONES;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'flex min-h-[88px] cursor-pointer items-start gap-3 rounded-card-lg border bg-surface p-4 text-left shadow-card transition hover:border-primary/50',
        active ? 'border-primary ring-2 ring-primary/20' : 'border-border',
      )}
    >
      <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl', TONES[tone])}>
        <Icon className="size-5" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-medium text-muted">{label}</span>
        {value === null ? (
          <Skeleton className="mt-1.5 h-7 w-12" />
        ) : (
          <span className="mt-0.5 block text-2xl font-semibold tabular-nums text-foreground">
            {value}
          </span>
        )}
        {hint ? <span className="block text-xs text-muted">{hint}</span> : null}
      </span>
    </button>
  );
}
