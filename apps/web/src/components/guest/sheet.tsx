'use client';

import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';

/** Mobile bottom sheet (centered dialog from 640 px). Escape and backdrop close it. */
export function Sheet({
  labelledBy,
  onClose,
  children,
  footer,
  closeOnImage = false,
}: {
  labelledBy: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  /** Floating close button over a hero image. */
  closeOnImage?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      prev?.focus();
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
      role="presentation"
    >
      <button
        type="button"
        aria-label="Kapat"
        className="absolute inset-0 cursor-default bg-black/50 motion-safe:animate-[orb-fade_150ms_ease-out]"
        onClick={onClose}
        tabIndex={-1}
      />
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        className="relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-surface shadow-2xl outline-none motion-safe:animate-[orb-sheet-up_240ms_cubic-bezier(0.2,0.8,0.2,1)] sm:max-w-lg sm:rounded-2xl"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Kapat"
          className={`absolute right-3 top-3 z-10 inline-flex size-10 cursor-pointer items-center justify-center rounded-full transition ${
            closeOnImage
              ? 'bg-black/45 text-white backdrop-blur hover:bg-black/60'
              : 'bg-surface-muted text-foreground hover:bg-border'
          }`}
        >
          <X className="size-5" aria-hidden />
        </button>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
        {footer ? (
          <div className="border-t border-border bg-surface px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function Stepper({
  value,
  onChange,
  min = 1,
  max = 50,
  label,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  label: string;
}) {
  const btn =
    'inline-flex size-10 cursor-pointer items-center justify-center rounded-full text-lg font-semibold transition hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-40';
  return (
    <div
      className="inline-flex items-center rounded-full border border-border"
      role="group"
      aria-label={label}
    >
      <button
        type="button"
        className={btn}
        onClick={() => onChange(value - 1)}
        disabled={value <= min}
        aria-label="Azalt"
      >
        −
      </button>
      <span className="min-w-8 text-center font-semibold tabular-nums" aria-live="polite">
        {value}
      </span>
      <button
        type="button"
        className={btn}
        onClick={() => onChange(value + 1)}
        disabled={value >= max}
        aria-label="Artır"
      >
        +
      </button>
    </div>
  );
}
