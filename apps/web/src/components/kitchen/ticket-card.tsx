'use client';

import { Check, Clock, Flame, MessageSquareText, Play, Printer } from 'lucide-react';
import type { KitchenTicketView } from '@cosmospos/types';
import { Button } from '../ui/button';

export function elapsedMinutes(iso: string, now: number): number {
  return Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
}

export function formatElapsed(iso: string, now: number): string {
  const sec = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m >= 60 ? `${Math.floor(m / 60)} sa ${m % 60} dk` : `${m}:${String(s).padStart(2, '0')}`;
}

/** Normal → warning at the station limit → late at twice the limit. */
export function urgency(ticket: KitchenTicketView, now: number): 'normal' | 'warning' | 'late' {
  const min = elapsedMinutes(ticket.placedAt, now);
  const limit = ticket.station.warnAfterMinutes;
  return min >= limit * 2 ? 'late' : min >= limit ? 'warning' : 'normal';
}

const URGENCY_STYLES = {
  normal: 'border-border',
  warning: 'border-warning ring-1 ring-warning/40',
  late: 'border-danger ring-2 ring-danger/50',
} as const;

const HEADER_STYLES = {
  normal: 'bg-surface-muted',
  warning: 'bg-warning/15',
  late: 'bg-danger/15',
} as const;

export function TicketCard({
  ticket,
  now,
  busy,
  canProcess,
  onStart,
  onReady,
  onPrint,
}: {
  ticket: KitchenTicketView;
  onPrint?: () => void;
  now: number;
  busy: boolean;
  canProcess: boolean;
  onStart: () => void;
  onReady: (itemIds?: string[]) => void;
}) {
  const level = urgency(ticket, now);
  const open = ticket.items.filter((i) => i.status === 'pending' || i.status === 'preparing');
  const started = ticket.status !== 'accepted';

  return (
    <article
      className={`flex flex-col overflow-hidden rounded-card-lg border bg-surface shadow-card ${URGENCY_STYLES[level]}`}
      aria-label={`Sipariş ${ticket.orderNumber}, ${ticket.station.name}`}
    >
      <header
        className={`flex items-start justify-between gap-3 px-4 py-3 ${HEADER_STYLES[level]}`}
      >
        <div className="min-w-0">
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold tabular-nums">#{ticket.orderNumber}</span>
            <span className="truncate text-sm font-semibold">
              {ticket.table
                ? `Masa ${ticket.table.number}${ticket.table.name && ticket.table.name !== `Masa ${ticket.table.number}` ? ` · ${ticket.table.name}` : ''}`
                : 'Masasız'}
            </span>
          </div>
          <div className="mt-0.5 flex items-center gap-2 text-xs text-muted">
            {ticket.station.name} · {started ? 'Hazırlanıyor' : 'Sırada'}
            {onPrint ? (
              <button
                type="button"
                onClick={onPrint}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 hover:bg-surface hover:text-foreground"
                aria-label={`Sipariş ${ticket.orderNumber} fişini yazdır`}
              >
                <Printer className="size-3.5" aria-hidden /> Fiş
              </button>
            ) : null}
          </div>
        </div>
        <div
          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-sm font-semibold tabular-nums ${
            level === 'late'
              ? 'bg-danger text-white'
              : level === 'warning'
                ? 'bg-warning text-ink'
                : 'bg-surface text-foreground'
          }`}
          title="Sipariş verildiğinden beri geçen süre"
        >
          {level === 'late' ? (
            <Flame className="size-4" aria-hidden />
          ) : (
            <Clock className="size-4" aria-hidden />
          )}
          {formatElapsed(ticket.placedAt, now)}
          {level !== 'normal' ? <span className="sr-only">(gecikiyor)</span> : null}
        </div>
      </header>

      {ticket.customerNote ? (
        <p className="flex gap-2 border-b border-border bg-info/10 px-4 py-2 text-sm">
          <MessageSquareText className="mt-0.5 size-4 shrink-0 text-info" aria-hidden />
          {ticket.customerNote}
        </p>
      ) : null}

      <ul className="flex-1 divide-y divide-border">
        {ticket.items.map((item) => {
          const done = item.status === 'ready';
          const gone = item.status === 'cancelled' || item.status === 'rejected';
          const actionable = canProcess && !done && !gone;
          return (
            <li key={item.id}>
              <button
                type="button"
                disabled={!actionable || busy}
                onClick={() => onReady([item.id])}
                className={`flex w-full items-start gap-3 px-4 py-3 text-left transition ${
                  actionable ? 'cursor-pointer hover:bg-surface-muted' : 'cursor-default'
                } ${done || gone ? 'opacity-55' : ''}`}
                aria-label={
                  actionable ? `${item.quantity} ${item.name} hazır olarak işaretle` : undefined
                }
              >
                <span
                  className={`mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-md border-2 ${
                    done ? 'border-success bg-success text-white' : 'border-border'
                  }`}
                  aria-hidden
                >
                  {done ? <Check className="size-4" /> : null}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block text-base font-semibold ${gone ? 'line-through' : ''}`}>
                    <span className="tabular-nums">{item.quantity}×</span> {item.name}
                    {item.variantName ? (
                      <span className="font-normal text-muted"> ({item.variantName})</span>
                    ) : null}
                  </span>
                  {item.added.map((m) => (
                    <span key={`a-${m}`} className="block text-sm font-medium text-success">
                      + {m}
                    </span>
                  ))}
                  {item.removed.map((m) => (
                    <span key={`r-${m}`} className="block text-sm font-semibold text-danger">
                      − {m}
                    </span>
                  ))}
                  {item.note ? (
                    <span className="mt-1 block rounded-md bg-warning/15 px-2 py-1 text-sm">
                      Not: {item.note}
                    </span>
                  ) : null}
                  {item.allergenCodes.length > 0 ? (
                    <span className="mt-1 block text-xs text-muted">
                      Alerjen: {item.allergenNames.join(', ')}
                    </span>
                  ) : null}
                  {gone ? <span className="block text-xs text-danger">İptal edildi</span> : null}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {canProcess && open.length > 0 ? (
        <footer className="flex gap-2 border-t border-border p-3">
          {!started ? (
            <Button
              variant="secondary"
              size="lg"
              className="flex-1"
              onClick={onStart}
              disabled={busy}
              icon={<Play className="size-4" aria-hidden />}
            >
              Başla
            </Button>
          ) : null}
          <Button
            size="lg"
            className="flex-1"
            onClick={() => onReady()}
            loading={busy}
            icon={<Check className="size-4" aria-hidden />}
          >
            {open.length === ticket.items.length ? 'Hazır' : `Kalan ${open.length} hazır`}
          </Button>
        </footer>
      ) : null}
    </article>
  );
}
