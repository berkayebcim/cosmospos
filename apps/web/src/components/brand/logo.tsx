import { useId } from 'react';
import { BRAND } from '@cosmospos/shared';

/**
 * CosmosPos logo system.
 *  - Mark: the C of CosmosPos as an open ring, crossed by a tilted orbit whose
 *    orange satellite leaves through the opening.
 *  - Wordmark: "Cosmos" in the text colour, "Pos" in the brand orange.
 *  - Tones: `auto` follows the text colour and theme, `onLight` / `onDark` are fixed.
 * Static SVG exports of every variant live in /public/brand.
 */
export type LogoTone = 'auto' | 'onLight' | 'onDark';

const RING: Record<LogoTone, string> = {
  auto: 'currentColor',
  onLight: 'var(--orb-ink)',
  onDark: '#ffffff',
};
const ACCENT: Record<LogoTone, string> = {
  auto: 'var(--orb-primary-text)',
  onLight: '#a84600',
  onDark: 'var(--orb-brand)',
};

/** Geometry shared with the static SVG exports (48×48 grid). */
export const MARK_PATHS = {
  ring: 'M 33.3 14.7 A 13 13 0 1 0 33.3 33.3',
  ringWidth: 5,
  orbitTransform: 'translate(24 24) rotate(-28)',
  orbitBack: 'M -21 0 A 21 7.5 0 0 1 21 0',
  orbitFront: 'M -21 0 A 21 7.5 0 0 0 21 0',
  satellite: { cx: 20, cy: 0, r: 3.6 },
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
  const { ring, ringWidth, orbitTransform, orbitBack, orbitFront, satellite } = MARK_PATHS;
  const gradient = useId();
  const stroke = `url(#${gradient})`;
  return (
    <svg
      viewBox="0 0 48 48"
      className={className}
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
    >
      {title ? <title>{title}</title> : null}
      <defs>
        <linearGradient id={gradient} gradientUnits="userSpaceOnUse" x1="-21" y1="0" x2="21" y2="0">
          <stop offset="0" stopColor="#5b54ff" />
          <stop offset="0.5" stopColor="#8f5bff" />
          <stop offset="1" stopColor="#ff7800" />
        </linearGradient>
      </defs>
      <g transform={orbitTransform} fill="none" stroke={stroke} strokeLinecap="round">
        <path d={orbitBack} strokeWidth="2.25" strokeOpacity="0.55" />
      </g>
      <path
        d={ring}
        fill="none"
        stroke={RING[tone]}
        strokeWidth={ringWidth}
        strokeLinecap="round"
      />
      <g transform={orbitTransform} fill="none" stroke={stroke} strokeLinecap="round">
        <path d={orbitFront} strokeWidth="2.25" />
        <circle
          cx={satellite.cx}
          cy={satellite.cy}
          r={satellite.r}
          fill="var(--orb-brand)"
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
  const lead = BRAND.productName.slice(0, -3);
  return (
    <span
      className={`font-semibold tracking-tight ${className}`}
      style={{ color: tone === 'auto' ? undefined : RING[tone] }}
    >
      {lead}
      <span style={{ color: ACCENT[tone] }}>{BRAND.productName.slice(lead.length)}</span>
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
