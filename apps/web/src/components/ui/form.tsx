'use client';

import {
  createContext,
  forwardRef,
  useContext,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../lib/cn';

interface FieldCtx {
  id: string;
  describedBy?: string;
  invalid: boolean;
}
const FieldContext = createContext<FieldCtx | null>(null);

/** Label + control + hint/error, wiring id, aria-describedby and aria-invalid. */
export function FormField({
  label,
  hint,
  error,
  required,
  optional,
  children,
  className,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  required?: boolean;
  optional?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const id = useId();
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <FieldContext.Provider value={{ id, describedBy, invalid: Boolean(error) }}>
      <div className={cn('space-y-1.5', className)}>
        <label
          htmlFor={id}
          className="flex items-baseline gap-1.5 text-sm font-medium text-foreground"
        >
          {label}
          {required ? (
            <span className="text-danger" aria-hidden>
              *
            </span>
          ) : null}
          {optional ? <span className="text-xs font-normal text-muted">(isteğe bağlı)</span> : null}
        </label>
        {children}
        {error ? (
          <p id={`${id}-error`} className="text-xs font-medium text-danger" role="alert">
            {error}
          </p>
        ) : hint ? (
          <p id={`${id}-hint`} className="text-xs text-muted">
            {hint}
          </p>
        ) : null}
      </div>
    </FieldContext.Provider>
  );
}

function useField() {
  return useContext(FieldContext);
}

export const CONTROL =
  'w-full rounded-lg border bg-surface text-[15px] text-foreground outline-none transition duration-150 placeholder:text-muted/70 focus:border-primary focus:ring-4 focus:ring-primary/15 disabled:cursor-not-allowed disabled:bg-surface-muted disabled:opacity-70';

const controlState = (invalid: boolean) =>
  invalid ? 'border-danger focus:border-danger focus:ring-danger/15' : 'border-border';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  // Text boxes show no placeholder text anywhere in the product: labels carry the meaning.
  function Input({ className, placeholder: _placeholder, ...rest }, ref) {
    const f = useField();
    return (
      <input
        ref={ref}
        id={rest.id ?? f?.id}
        aria-invalid={f?.invalid || undefined}
        aria-describedby={f?.describedBy}
        className={cn(CONTROL, 'h-11 px-3.5', controlState(Boolean(f?.invalid)), className)}
        {...rest}
      />
    );
  },
);

export const Textarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement>
>(function Textarea({ className, rows = 3, placeholder: _placeholder, ...rest }, ref) {
  const f = useField();
  return (
    <textarea
      ref={ref}
      rows={rows}
      id={rest.id ?? f?.id}
      aria-invalid={f?.invalid || undefined}
      aria-describedby={f?.describedBy}
      className={cn(CONTROL, 'px-3.5 py-2.5', controlState(Boolean(f?.invalid)), className)}
      {...rest}
    />
  );
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(
  function Select({ className, children, ...rest }, ref) {
    const f = useField();
    return (
      <div className="relative">
        <select
          ref={ref}
          id={rest.id ?? f?.id}
          aria-invalid={f?.invalid || undefined}
          aria-describedby={f?.describedBy}
          className={cn(
            CONTROL,
            'h-11 cursor-pointer appearance-none pl-3.5 pr-10',
            controlState(Boolean(f?.invalid)),
            className,
          )}
          {...rest}
        >
          {children}
        </select>
        <ChevronDown
          className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted"
          aria-hidden
        />
      </div>
    );
  },
);

/** Checkbox with its own label (not wrapped in FormField). */
export const Checkbox = forwardRef<
  HTMLInputElement,
  Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
    label: ReactNode;
    description?: ReactNode;
  }
>(function Checkbox({ label, description, className, ...rest }, ref) {
  const id = useId();
  return (
    <div className={cn('flex gap-3', className)}>
      <input
        ref={ref}
        id={rest.id ?? id}
        type="checkbox"
        className="mt-0.5 size-[18px] shrink-0 cursor-pointer rounded border-border accent-[var(--orb-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        {...rest}
      />
      <label htmlFor={rest.id ?? id} className="cursor-pointer text-sm">
        <span className="font-medium text-foreground">{label}</span>
        {description ? (
          <span className="mt-0.5 block text-xs text-muted">{description}</span>
        ) : null}
      </label>
    </div>
  );
});

/** Accessible switch (role="switch"), for on/off settings. */
export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <label htmlFor={id} className="text-sm font-medium text-foreground">
          {label}
        </label>
        {description ? <p className="mt-0.5 text-xs text-muted">{description}</p> : null}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50',
          checked ? 'bg-primary' : 'bg-border',
        )}
      >
        <span
          className={cn(
            'inline-block size-5 rounded-full bg-white shadow transition-transform duration-200',
            checked ? 'translate-x-[22px]' : 'translate-x-0.5',
          )}
        />
      </button>
    </div>
  );
}

/** Groups related fields under a heading inside long forms. */
export function FormSection({
  title,
  description,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <fieldset className="grid gap-x-8 gap-y-4 border-t border-border pt-6 first:border-t-0 first:pt-0 lg:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
      <legend className="sr-only">{title}</legend>
      <div aria-hidden>
        <p className="text-sm font-semibold text-foreground">{title}</p>
        {description ? (
          <p className="mt-1 text-xs leading-relaxed text-muted">{description}</p>
        ) : null}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}
