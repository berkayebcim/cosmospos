'use client';

import { X } from 'lucide-react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { cn } from '../../lib/cn';
import { Button } from './button';

/**
 * Modal and Drawer use the native <dialog> element: focus trapping, Escape,
 * inert background and top-layer stacking come from the browser.
 */
function useDialog(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const cancel = (e: Event) => {
      e.preventDefault();
      onClose();
    };
    d.addEventListener('cancel', cancel);
    return () => d.removeEventListener('cancel', cancel);
  }, [onClose]);
  return ref;
}

export function IconButton({
  label,
  onClick,
  children,
  className,
  type = 'button',
  ...rest
}: {
  label: string;
  onClick?: () => void;
  children: ReactNode;
  className?: string;
  type?: 'button' | 'submit';
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'children' | 'type'>) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        'inline-grid size-10 shrink-0 cursor-pointer place-items-center rounded-lg text-muted transition duration-150 hover:bg-surface-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:pointer-events-none disabled:opacity-50',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
}) {
  const ref = useDialog(open, onClose);
  const titleId = useId();
  const width = { sm: 'max-w-md', md: 'max-w-lg', lg: 'max-w-2xl' }[size];
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className={cn(
        'orb-dialog m-auto w-[calc(100%-2rem)] rounded-card-lg border border-border bg-surface p-0 text-foreground shadow-[0_24px_64px_rgb(0_0_0/0.22)] backdrop:bg-[rgb(10_20_28/0.55)] backdrop:backdrop-blur-[2px]',
        width,
      )}
    >
      {open ? (
        <div className="flex max-h-[85dvh] flex-col">
          <header className="flex items-start justify-between gap-4 border-b border-border px-6 py-4">
            <div className="space-y-1">
              <h2 id={titleId} className="text-lg font-semibold tracking-tight">
                {title}
              </h2>
              {description ? <p className="text-sm text-muted">{description}</p> : null}
            </div>
            <IconButton label="Kapat" onClick={onClose} className="-mr-2 -mt-1">
              <X className="size-5" aria-hidden />
            </IconButton>
          </header>
          <div className="overflow-y-auto px-6 py-5">{children}</div>
          {footer ? (
            <footer className="flex flex-wrap justify-end gap-2 border-t border-border bg-surface-muted/40 px-6 py-4">
              {footer}
            </footer>
          ) : null}
        </div>
      ) : null}
    </dialog>
  );
}

/** Side panel for detail views and longer forms; full screen on phones. */
export function Drawer({
  open,
  onClose,
  title,
  description,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const ref = useDialog(open, onClose);
  const titleId = useId();
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className="orb-drawer m-0 ml-auto h-dvh max-h-dvh w-full max-w-xl border-l border-border bg-surface p-0 text-foreground shadow-[0_0_64px_rgb(0_0_0/0.25)] backdrop:bg-[rgb(10_20_28/0.5)]"
    >
      {open ? (
        <div className="flex h-full flex-col">
          <header className="flex items-start justify-between gap-4 border-b border-border px-6 py-4">
            <div className="min-w-0 space-y-1">
              <h2 id={titleId} className="text-lg font-semibold tracking-tight">
                {title}
              </h2>
              {description ? <p className="text-sm text-muted">{description}</p> : null}
            </div>
            <IconButton label="Kapat" onClick={onClose} className="-mr-2 -mt-1">
              <X className="size-5" aria-hidden />
            </IconButton>
          </header>
          <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
          {footer ? (
            <footer className="flex flex-wrap justify-end gap-2 border-t border-border bg-surface px-6 py-4">
              {footer}
            </footer>
          ) : null}
        </div>
      ) : null}
    </dialog>
  );
}

/** Confirmation for destructive or irreversible actions. */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Onayla',
  tone = 'danger',
  loading,
  children,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  tone?: 'danger' | 'primary';
  loading?: boolean;
  children?: ReactNode;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            Vazgeç
          </Button>
          <Button
            variant={tone === 'danger' ? 'dangerSolid' : 'primary'}
            onClick={onConfirm}
            loading={loading}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {description ? <p className="text-sm leading-relaxed text-muted">{description}</p> : null}
      {children ? <div className={description ? 'mt-4' : ''}>{children}</div> : null}
    </Modal>
  );
}

/** Menu button with keyboard support (arrow keys, Escape, outside click). */
export function DropdownMenu({
  trigger,
  label,
  items,
  align = 'end',
}: {
  trigger: ReactNode;
  label: string;
  items: (
    | {
        label: string;
        onSelect: () => void;
        icon?: ReactNode;
        danger?: boolean;
        disabled?: boolean;
      }
    | 'separator'
  )[];
  align?: 'start' | 'end';
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const menuId = useId();
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    root.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')?.focus();
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      setOpen(false);
      root.current?.querySelector<HTMLElement>('[aria-haspopup]')?.focus();
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const nodes = [
        ...(root.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? []),
      ];
      const i = nodes.indexOf(document.activeElement as HTMLElement);
      nodes[(i + (e.key === 'ArrowDown' ? 1 : -1) + nodes.length) % nodes.length]?.focus();
    }
  };
  return (
    <div ref={root} className="relative" onKeyDown={onKey}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={label}
        onClick={() => setOpen((v) => !v)}
        className="cursor-pointer rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        {trigger}
      </button>
      {open ? (
        <div
          id={menuId}
          role="menu"
          aria-label={label}
          className={cn(
            'orb-pop absolute z-40 mt-2 min-w-52 rounded-xl border border-border bg-surface p-1.5 shadow-[0_12px_32px_rgb(0_0_0/0.14)]',
            align === 'end' ? 'right-0' : 'left-0',
          )}
        >
          {items.map((item, i) =>
            item === 'separator' ? (
              <div key={`sep-${i}`} role="separator" className="my-1 h-px bg-border" />
            ) : (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={() => {
                  setOpen(false);
                  item.onSelect();
                }}
                className={cn(
                  'flex min-h-10 w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 text-left text-sm transition focus:bg-surface-muted focus:outline-none disabled:cursor-not-allowed disabled:opacity-50',
                  item.danger
                    ? 'text-danger hover:bg-danger/8'
                    : 'text-foreground hover:bg-surface-muted',
                )}
              >
                {item.icon}
                {item.label}
              </button>
            ),
          )}
        </div>
      ) : null}
    </div>
  );
}

// --- Toasts ------------------------------------------------------------------

interface ToastItem {
  id: number;
  tone: 'success' | 'danger' | 'info';
  message: string;
}
const ToastContext = createContext<((t: Omit<ToastItem, 'id'>) => void) | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const push = useCallback((t: Omit<ToastItem, 'id'>) => {
    const id = Date.now() + Math.random();
    setItems((xs) => [...xs.slice(-3), { ...t, id }]);
    setTimeout(
      () => setItems((xs) => xs.filter((x) => x.id !== id)),
      t.tone === 'danger' ? 7000 : 4500,
    );
  }, []);
  const tones = {
    success: 'border-success/30 before:bg-success',
    danger: 'border-danger/30 before:bg-danger',
    info: 'border-info/30 before:bg-info',
  };
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-4 bottom-4 z-[60] flex flex-col items-end gap-2 sm:left-auto sm:right-6 sm:w-96"
      >
        {items.map((t) => (
          <div
            key={t.id}
            role={t.tone === 'danger' ? 'alert' : 'status'}
            className={cn(
              'orb-toast pointer-events-auto relative w-full overflow-hidden rounded-xl border bg-surface py-3 pl-5 pr-10 text-sm text-foreground shadow-[0_12px_32px_rgb(0_0_0/0.16)] before:absolute before:inset-y-0 before:left-0 before:w-1',
              tones[t.tone],
            )}
          >
            {t.message}
            <button
              type="button"
              aria-label="Bildirimi kapat"
              onClick={() => setItems((xs) => xs.filter((x) => x.id !== t.id))}
              className="absolute right-2 top-2 grid size-7 cursor-pointer place-items-center rounded-md text-muted hover:bg-surface-muted hover:text-foreground"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const push = useContext(ToastContext);
  if (!push) throw new Error('useToast must be used inside ToastProvider');
  return {
    success: (message: string) => push({ tone: 'success', message }),
    error: (message: string) => push({ tone: 'danger', message }),
    info: (message: string) => push({ tone: 'info', message }),
  };
}
