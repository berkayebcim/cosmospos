import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

export type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'primary';

export const TONE_CLASSES: Record<Tone, string> = {
  neutral: 'bg-surface-muted text-muted ring-border',
  success: 'bg-success/12 text-success ring-success/25',
  warning:
    'bg-warning/15 text-[color-mix(in_srgb,var(--orb-warning)_62%,var(--orb-text-primary))] ring-warning/30',
  danger: 'bg-danger/10 text-danger ring-danger/25',
  info: 'bg-info/12 text-info ring-info/25',
  primary: 'bg-primary/12 text-primary ring-primary/25',
};

const DOT: Record<Tone, string> = {
  neutral: 'bg-muted',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  info: 'bg-info',
  primary: 'bg-primary',
};

export function Badge({
  tone = 'neutral',
  dot = false,
  children,
  className,
}: {
  tone?: Tone;
  dot?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset',
        TONE_CLASSES[tone],
        className,
      )}
    >
      {dot ? <span className={cn('size-1.5 rounded-full', DOT[tone])} aria-hidden /> : null}
      {children}
    </span>
  );
}

/** Status vocabulary shared by every screen, so a status always looks the same. */
const STATUS: Record<string, { label: string; tone: Tone }> = {
  // tenants
  trial: { label: 'Deneme', tone: 'info' },
  active: { label: 'Aktif', tone: 'success' },
  suspended: { label: 'Askıda', tone: 'danger' },
  inactive: { label: 'Pasif', tone: 'neutral' },
  // subscriptions
  trialing: { label: 'Deneme süresinde', tone: 'info' },
  past_due: { label: 'Ödeme gecikti', tone: 'warning' },
  canceled: { label: 'İptal edildi', tone: 'neutral' },
  // users
  invited: { label: 'Davet edildi', tone: 'warning' },
  disabled: { label: 'Devre dışı', tone: 'neutral' },
  // shifts
  scheduled: { label: 'Planlandı', tone: 'info' },
  completed: { label: 'Tamamlandı', tone: 'success' },
  missed: { label: 'Gelinmedi', tone: 'danger' },
  cancelled: { label: 'İptal', tone: 'neutral' },
  // support access
  requested: { label: 'Yanıt bekliyor', tone: 'warning' },
  expired: { label: 'Süresi doldu', tone: 'neutral' },
  rejected: { label: 'Reddedildi', tone: 'neutral' },
  revoked: { label: 'Geri alındı', tone: 'neutral' },
};

export function StatusPill({ status, label }: { status: string; label?: string }) {
  const s = STATUS[status] ?? { label: status, tone: 'neutral' as Tone };
  return (
    <Badge tone={s.tone} dot>
      {label ?? s.label}
    </Badge>
  );
}

export function statusLabel(status: string): string {
  return STATUS[status]?.label ?? status;
}
