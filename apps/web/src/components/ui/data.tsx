'use client';

import { ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { formatNumber } from '../../lib/format';
import { CONTROL } from './form';

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  className?: string;
  /** Right-aligned numeric column. */
  numeric?: boolean;
  /** Not shown in the mobile card layout. */
  hideOnMobile?: boolean;
}

/**
 * Table on wide screens, stacked cards below 768 px (no horizontal scroll).
 * The first column is the card title on mobile.
 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  onRowClick,
  caption,
  rowActions,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  caption: string;
  rowActions?: (row: T) => ReactNode;
}) {
  const [first, ...rest] = columns;
  return (
    <>
      <div className="hidden md:block">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-b border-border">
              {columns.map((c) => (
                <th
                  key={c.key}
                  scope="col"
                  className={cn(
                    'whitespace-nowrap px-4 py-3 text-xs font-semibold uppercase tracking-wide text-muted first:pl-6',
                    c.numeric && 'text-right',
                    c.className,
                  )}
                >
                  {c.header}
                </th>
              ))}
              {rowActions ? (
                <th scope="col" className="w-12 pr-6">
                  <span className="sr-only">İşlemler</span>
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={rowKey(row)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={cn(
                  'border-b border-border/70 transition-colors last:border-b-0',
                  onRowClick && 'cursor-pointer hover:bg-surface-muted/60',
                )}
              >
                {columns.map((c) => (
                  <td
                    key={c.key}
                    className={cn(
                      'px-4 py-3.5 align-middle first:pl-6',
                      c.numeric && 'text-right tabular-nums',
                      c.className,
                    )}
                  >
                    {c.cell(row)}
                  </td>
                ))}
                {rowActions ? (
                  <td className="pr-6 text-right" onClick={(e) => e.stopPropagation()}>
                    {rowActions(row)}
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-border md:hidden" aria-label={caption}>
        {rows.map((row) => (
          <li key={rowKey(row)} className="flex items-start gap-3 px-4 py-4">
            <div
              className={cn('min-w-0 flex-1 space-y-2', onRowClick && 'cursor-pointer')}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
            >
              {first ? <div className="font-medium">{first.cell(row)}</div> : null}
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
                {rest
                  .filter((c) => !c.hideOnMobile)
                  .map((c) => (
                    <div key={c.key} className="min-w-0">
                      <dt className="text-[11px] font-medium uppercase tracking-wide text-muted">
                        {c.header}
                      </dt>
                      <dd className="mt-0.5 truncate">{c.cell(row)}</dd>
                    </div>
                  ))}
              </dl>
            </div>
            {rowActions ? <div className="shrink-0">{rowActions(row)}</div> : null}
          </li>
        ))}
      </ul>
    </>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const btn =
    'inline-grid size-9 cursor-pointer place-items-center rounded-lg border border-border bg-surface text-muted transition hover:bg-surface-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40';
  return (
    <nav
      aria-label="Sayfalama"
      className="flex items-center justify-between gap-4 border-t border-border px-4 py-3 sm:px-6"
    >
      <p className="text-xs text-muted">
        <span className="font-medium text-foreground tabular-nums">
          {formatNumber(from)}–{formatNumber(to)}
        </span>{' '}
        / {formatNumber(total)} kayıt
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className={btn}
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
          aria-label="Önceki sayfa"
        >
          <ChevronLeft className="size-4" aria-hidden />
        </button>
        <span className="text-xs tabular-nums text-muted">
          {page} / {pages}
        </span>
        <button
          type="button"
          className={btn}
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
          aria-label="Sonraki sayfa"
        >
          <ChevronRight className="size-4" aria-hidden />
        </button>
      </div>
    </nav>
  );
}

/** Search box that reports its value after the user pauses typing. */
export function SearchInput({
  value,
  onChange,
  placeholder = 'Ara…',
  label = 'Ara',
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  label?: string;
  className?: string;
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  useEffect(() => {
    if (text === value) return;
    const t = setTimeout(() => onChange(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text, value, onChange]);
  return (
    <div className={cn('relative w-full sm:w-72', className)}>
      <Search
        className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
        aria-hidden
      />
      <input
        type="search"
        aria-label={label}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={placeholder}
        className={cn(
          CONTROL,
          'h-10 border-border pl-9 pr-9 text-sm [&::-webkit-search-cancel-button]:hidden',
        )}
      />
      {text ? (
        <button
          type="button"
          aria-label="Aramayı temizle"
          onClick={() => {
            setText('');
            onChange('');
          }}
          className="absolute right-1.5 top-1/2 grid size-7 -translate-y-1/2 cursor-pointer place-items-center rounded-md text-muted hover:bg-surface-muted hover:text-foreground"
        >
          <X className="size-4" aria-hidden />
        </button>
      ) : null}
    </div>
  );
}

/** Toolbar above a table: search + filters on the left, actions on the right. */
export function FilterBar({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
      <div className="flex flex-1 flex-wrap items-center gap-2">{children}</div>
      {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
    </div>
  );
}

/** Route-based tabs (each tab is a deep-linkable page). */
export function NavTabs({ tabs }: { tabs: { href: string; label: string; count?: number }[] }) {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Sekmeler"
      className="mb-6 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-border [scrollbar-width:none]"
    >
      {tabs.map((t) => {
        const active = pathname === t.href;
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'relative flex h-11 shrink-0 items-center gap-2 px-3 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-primary',
              active ? 'text-foreground' : 'text-muted hover:text-foreground',
            )}
          >
            {t.label}
            {t.count !== undefined ? (
              <span className="rounded-full bg-surface-muted px-1.5 text-[11px] tabular-nums text-muted">
                {t.count}
              </span>
            ) : null}
            {active ? (
              <span
                className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-primary"
                aria-hidden
              />
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}

/** Segmented control for in-page filters. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  label: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex rounded-lg border border-border bg-surface-muted p-0.5"
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'h-8 cursor-pointer rounded-md px-3 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-primary',
            value === o.value
              ? 'bg-surface text-foreground shadow-card'
              : 'text-muted hover:text-foreground',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
