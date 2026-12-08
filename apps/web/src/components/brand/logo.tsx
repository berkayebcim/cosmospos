import { BRAND } from '@orbitora/shared';

/**
 * Interim ORBITORA mark (orbit + satellite) and wordmark. The final logo
 * system is designed in Phase 3 (docs/product/DEVELOPMENT_ROADMAP.md).
 */
export function LogoMark({ className = 'size-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <circle
        cx="16"
        cy="16"
        r="11"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.35"
        strokeWidth="2"
      />
      <circle cx="16" cy="16" r="5" fill="currentColor" />
      <circle cx="25.5" cy="10.5" r="3" fill="var(--orb-emerald)" />
    </svg>
  );
}

export function Logo({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <LogoMark className="size-8" />
      <span className="text-lg font-semibold tracking-[0.18em]">{BRAND.productName}</span>
    </span>
  );
}
