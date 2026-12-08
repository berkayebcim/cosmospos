'use client';

import { useRef, type ClipboardEvent, type KeyboardEvent } from 'react';

/** Six single-digit boxes; supports paste, arrows and backspace navigation. */
export function OtpInput({
  value,
  onChange,
  onComplete,
  disabled,
  invalid,
  label = 'Doğrulama kodu',
}: {
  value: string;
  onChange: (value: string) => void;
  onComplete?: (value: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  label?: string;
}) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const digits = Array.from({ length: 6 }, (_, i) => value[i] ?? '');

  const update = (next: string) => {
    const clean = next.replace(/\D/g, '').slice(0, 6);
    onChange(clean);
    if (clean.length === 6) onComplete?.(clean);
    return clean;
  };

  /**
   * Handles a keystroke as well as multi-digit input (paste, password
   * managers, iOS/Android one-time-code autofill, which insert the whole code
   * into the focused box at once).
   */
  const handleInput = (index: number, raw: string) => {
    let incoming = raw.replace(/\D/g, '');
    if (!incoming) return;
    // A keystroke into an already filled box arrives as "old + new".
    const current = digits[index];
    if (incoming.length === 2 && current && incoming.startsWith(current))
      incoming = incoming.slice(1);
    const chars = digits.slice();
    for (let k = 0; k < incoming.length && index + k < 6; k++) chars[index + k] = incoming[k]!;
    update(chars.join(''));
    refs.current[Math.min(index + incoming.length, 5)]?.focus();
  };

  const handleKey = (index: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      e.preventDefault();
      const chars = digits.slice();
      if (chars[index]) {
        chars[index] = '';
      } else if (index > 0) {
        chars[index - 1] = '';
        refs.current[index - 1]?.focus();
      }
      onChange(chars.join('').slice(0, 6));
    } else if (e.key === 'ArrowLeft' && index > 0) {
      refs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      refs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const clean = update(e.clipboardData.getData('text'));
    refs.current[Math.min(clean.length, 5)]?.focus();
  };

  return (
    <fieldset className="space-y-2" disabled={disabled}>
      <legend className="text-sm font-medium">{label}</legend>
      <div className="flex justify-between gap-2" onPaste={handlePaste}>
        {digits.map((d, i) => (
          <input
            key={i}
            ref={(el) => {
              refs.current[i] = el;
            }}
            value={d}
            onChange={(e) => handleInput(i, e.target.value)}
            onKeyDown={(e) => handleKey(i, e)}
            onFocus={(e) => e.target.select()}
            inputMode="numeric"
            autoComplete={i === 0 ? 'one-time-code' : 'off'}
            aria-label={`${label} ${i + 1}. hane`}
            aria-invalid={invalid || undefined}
            className={`h-13 w-full min-w-0 rounded-xl border bg-surface text-center text-xl font-semibold tabular-nums outline-none transition focus:border-primary focus:ring-4 focus:ring-primary/15 ${invalid ? 'border-danger' : 'border-border'}`}
          />
        ))}
      </div>
    </fieldset>
  );
}
