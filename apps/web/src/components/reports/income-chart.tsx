'use client';

import { useMemo, useState } from 'react';
import type { ReportBucket } from '@cosmospos/types';
import { formatMoney } from '../../lib/money';

type Granularity = 'day' | 'week' | 'month';

const SERIES = [
  { key: 'incomeMinor', label: 'Gelir', color: 'var(--orb-series-1)' },
  { key: 'costMinor', label: 'Gider', color: 'var(--orb-series-2)' },
] as const;

export function bucketLabel(start: string, g: Granularity, long = false): string {
  const d = new Date(`${start}T12:00:00Z`);
  if (g === 'month')
    return d.toLocaleDateString('tr-TR', {
      month: long ? 'long' : 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
  const s = d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return g === 'week' ? (long ? `${s} haftası` : s) : s;
}

/** Round axis maximum to 1/2/5 × 10^n with 4 ticks. */
function niceTicks(max: number): number[] {
  if (max <= 0) return [0];
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw)!;
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}

const compact = (minor: number) =>
  new Intl.NumberFormat('tr-TR', { notation: 'compact', maximumFractionDigits: 1 }).format(
    minor / 100,
  );

/**
 * Income vs. expenses (purchases + operating) per period: grouped bars on one
 * money axis, legend + hover tooltip + table view (identity is never colour alone).
 */
export function IncomeChart({
  series,
  granularity,
}: {
  series: ReportBucket[];
  granularity: Granularity;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const rows = useMemo(
    () => series.map((s) => ({ ...s, costMinor: s.purchaseMinor + s.expenseMinor })),
    [series],
  );
  const max = Math.max(0, ...rows.flatMap((r) => [r.incomeMinor, r.costMinor]));
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1] || 1;

  const W = 720;
  const H = 260;
  const pad = { l: 56, r: 12, t: 12, b: 28 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;
  const band = plotW / Math.max(1, rows.length);
  const barW = Math.max(2, Math.min(28, (band - 8) / 2 - 1));
  const y = (v: number) => pad.t + plotH - (Math.max(0, v) / top) * plotH;
  const labelEvery = Math.ceil(rows.length / 10);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <ul className="flex gap-4 text-sm text-muted" aria-label="Açıklama">
          {SERIES.map((s) => (
            <li key={s.key} className="flex items-center gap-2">
              <span className="size-3 rounded-sm" style={{ background: s.color }} aria-hidden />
              {s.label}
              {s.key === 'costMinor' ? <span className="text-xs">(tedarik + işletme)</span> : null}
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={() => setTable((v) => !v)}
          className="cursor-pointer text-sm font-medium text-primary hover:underline"
        >
          {table ? 'Grafiği göster' : 'Tablo olarak göster'}
        </button>
      </div>

      {table ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">Dönem bazında gelir, gider ve kâr</caption>
            <thead className="text-left text-xs text-muted">
              <tr>
                <th scope="col" className="py-2 pr-4 font-medium">
                  Dönem
                </th>
                <th scope="col" className="py-2 pr-4 text-right font-medium">
                  Gelir
                </th>
                <th scope="col" className="py-2 pr-4 text-right font-medium">
                  Tedarik
                </th>
                <th scope="col" className="py-2 pr-4 text-right font-medium">
                  İşletme gideri
                </th>
                <th scope="col" className="py-2 pr-4 text-right font-medium">
                  Kâr
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Sipariş
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r) => (
                <tr key={r.start}>
                  <td className="py-2 pr-4">{bucketLabel(r.start, granularity, true)}</td>
                  <td className="py-2 pr-4 text-right tabular-nums">
                    {formatMoney(r.incomeMinor)}
                  </td>
                  <td className="py-2 pr-4 text-right tabular-nums">
                    {formatMoney(r.purchaseMinor)}
                  </td>
                  <td className="py-2 pr-4 text-right tabular-nums">
                    {formatMoney(r.expenseMinor)}
                  </td>
                  <td
                    className={`py-2 pr-4 text-right tabular-nums ${r.profitMinor < 0 ? 'text-danger' : ''}`}
                  >
                    {formatMoney(r.profitMinor)}
                  </td>
                  <td className="py-2 text-right tabular-nums">{r.orders}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="relative">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="h-auto w-full"
            role="img"
            aria-label="Gelir ve gider grafiği"
          >
            {ticks.map((t) => (
              <g key={t}>
                <line
                  x1={pad.l}
                  x2={W - pad.r}
                  y1={y(t)}
                  y2={y(t)}
                  stroke="var(--orb-border)"
                  strokeWidth={1}
                />
                <text
                  x={pad.l - 8}
                  y={y(t)}
                  dy="0.32em"
                  textAnchor="end"
                  fontSize={11}
                  fill="var(--orb-text-secondary)"
                >
                  {compact(t)}
                </text>
              </g>
            ))}
            {rows.map((r, i) => {
              const cx = pad.l + band * i + band / 2;
              return (
                <g key={r.start}>
                  {hover === i ? (
                    <rect
                      x={pad.l + band * i}
                      y={pad.t}
                      width={band}
                      height={plotH}
                      fill="var(--orb-surface-muted)"
                    />
                  ) : null}
                  {SERIES.map((s, k) => {
                    const v = r[s.key];
                    const h = Math.max(0, y(0) - y(v));
                    const x = cx - barW - 1 + k * (barW + 2);
                    if (h <= 0) return null;
                    const rad = Math.min(4, h, barW / 2);
                    // Rounded data end, square at the baseline.
                    return (
                      <path
                        key={s.key}
                        d={`M${x},${y(0)} V${y(v) + rad} Q${x},${y(v)} ${x + rad},${y(v)} H${x + barW - rad} Q${x + barW},${y(v)} ${x + barW},${y(v) + rad} V${y(0)} Z`}
                        fill={s.color}
                      />
                    );
                  })}
                  {i % labelEvery === 0 ? (
                    <text
                      x={cx}
                      y={H - 8}
                      textAnchor="middle"
                      fontSize={11}
                      fill="var(--orb-text-secondary)"
                    >
                      {bucketLabel(r.start, granularity)}
                    </text>
                  ) : null}
                  <rect
                    x={pad.l + band * i}
                    y={pad.t}
                    width={band}
                    height={plotH + pad.b}
                    fill="transparent"
                    onMouseEnter={() => setHover(i)}
                    onMouseLeave={() => setHover(null)}
                    onFocus={() => setHover(i)}
                    onBlur={() => setHover(null)}
                    tabIndex={0}
                    aria-label={`${bucketLabel(r.start, granularity, true)}: gelir ${formatMoney(r.incomeMinor)}, gider ${formatMoney(r.costMinor)}`}
                  />
                </g>
              );
            })}
            <line
              x1={pad.l}
              x2={W - pad.r}
              y1={y(0)}
              y2={y(0)}
              stroke="var(--orb-text-secondary)"
              strokeWidth={1}
            />
          </svg>
          {hover !== null && rows[hover] ? (
            <div
              className="pointer-events-none absolute top-2 z-10 min-w-48 rounded-lg border border-border bg-surface px-3 py-2 text-sm shadow-card"
              style={{
                left: `${((pad.l + band * hover + band / 2) / W) * 100}%`,
                transform: hover > rows.length / 2 ? 'translateX(-105%)' : 'translateX(5%)',
              }}
            >
              <div className="mb-1 font-semibold">
                {bucketLabel(rows[hover].start, granularity, true)}
              </div>
              {SERIES.map((s) => (
                <div key={s.key} className="flex items-center justify-between gap-4">
                  <span className="flex items-center gap-2 text-muted">
                    <span
                      className="size-2.5 rounded-sm"
                      style={{ background: s.color }}
                      aria-hidden
                    />
                    {s.label}
                  </span>
                  <span className="tabular-nums">{formatMoney(rows[hover]![s.key])}</span>
                </div>
              ))}
              <div className="mt-1 flex justify-between gap-4 border-t border-border pt-1 font-medium">
                <span>Kâr</span>
                <span
                  className={`tabular-nums ${rows[hover].profitMinor < 0 ? 'text-danger' : ''}`}
                >
                  {formatMoney(rows[hover].profitMinor)}
                </span>
              </div>
              <div className="text-xs text-muted">{rows[hover].orders} sipariş</div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
