import { BRAND } from '@orbitora/shared';

/**
 * ORBITORA logo system.
 *  - Mark ("O" symbol): the O of ORBITORA as a solid ring, crossed by a tilted
 *    orbit with an emerald satellite: one platform, every operation in orbit.
 *  - Wordmark: ORBITORA in Inter SemiBold with open tracking.
 *  - Lockups: horizontal (mark + wordmark) and vertical (stacked).
 *  - Tones: `auto` follows the text colour, `onLight` = Deep Navy ring,
 *    `onDark` = white ring. The orbit is always Emerald.
 * Static SVG exports of every variant live in /public/brand.
 */
export type LogoTone = 'auto' | 'onLight' | 'onDark';

const RING: Record<LogoTone, string> = {
  auto: 'currentColor',
  onLight: 'var(--orb-deep-navy)',
  onDark: '#ffffff',
};

/** Geometry shared with the static SVG exports (48×48 grid). */
export const MARK_PATHS = {
  ring: { cx: 24, cy: 24, r: 12.5, strokeWidth: 5 },
  orbitTransform: 'translate(24 24) rotate(-28)',
  orbitBack: 'M -21 0 A 21 7.5 0 0 1 21 0',
  orbitFront: 'M -21 0 A 21 7.5 0 0 0 21 0',
  satellite: { cx: 15.6, cy: 5, r: 3.4 },
} as const;

export function LogoMark({
  className = 'size-8',
  tone = 'auto',
  title,
}: {
  className?: string;
  tone?: LogoTone;
  title?: string;
}) {
  const { ring, orbitTransform, orbitBack, orbitFront, satellite } = MARK_PATHS;
  return (
    <svg
      viewBox="0 0 48 48"
      className={className}
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
    >
      {title ? <title>{title}</title> : null}
      <g transform={orbitTransform} fill="none" stroke="var(--orb-emerald)" strokeLinecap="round">
        <path d={orbitBack} strokeWidth="2.25" strokeOpacity="0.45" />
      </g>
      <circle
        cx={ring.cx}
        cy={ring.cy}
        r={ring.r}
        fill="none"
        stroke={RING[tone]}
        strokeWidth={ring.strokeWidth}
      />
      <g transform={orbitTransform} fill="none" stroke="var(--orb-emerald)" strokeLinecap="round">
        <path d={orbitFront} strokeWidth="2.25" />
        <circle
          cx={satellite.cx}
          cy={satellite.cy}
          r={satellite.r}
          fill="var(--orb-emerald)"
          stroke="none"
        />
      </g>
    </svg>
  );
}

export function Wordmark({
  className = '',
  tone = 'auto',
}: {
  className?: string;
  tone?: LogoTone;
}) {
  return (
    <span
      className={`font-semibold tracking-[0.2em] ${className}`}
      style={{ color: tone === 'auto' ? undefined : RING[tone] }}
    >
      {BRAND.productName}
    </span>
  );
}

export function Logo({
  className = '',
  variant = 'horizontal',
  tone = 'auto',
  size = 'md',
}: {
  className?: string;
  variant?: 'horizontal' | 'vertical';
  tone?: LogoTone;
  size?: 'sm' | 'md' | 'lg';
}) {
  const mark = { sm: 'size-7', md: 'size-8', lg: 'size-12' }[size];
  const text = { sm: 'text-base', md: 'text-lg', lg: 'text-2xl' }[size];
  return (
    <span
      className={`inline-flex items-center ${variant === 'vertical' ? 'flex-col gap-2' : 'gap-2.5'} ${className}`}
      aria-label={BRAND.productName}
      role="img"
    >
      <LogoMark className={mark} tone={tone} />
      <Wordmark className={text} tone={tone} />
    </span>
  );
}
