'use client';

import {
  BarChart3,
  ChefHat,
  Download,
  Printer,
  Receipt,
  ShoppingBag,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import type { FinancialReport } from '@cosmospos/types';
import { IncomeChart } from '../../../../components/reports/income-chart';
import { useBranches } from '../../../../components/shell/branch-context';
import { useSession } from '../../../../components/session/session-provider';
import { Segmented } from '../../../../components/ui/data';
import { Input, Select } from '../../../../components/ui/form';
import {
  ErrorState,
  ForbiddenState,
  LoadingRows,
  PageHeader,
  StatCard,
} from '../../../../components/ui/layout';
import { todayIn } from '../../../../lib/business-date';
import {
  EXPENSE_CATEGORY_LABELS,
  ORDER_SOURCE_LABELS,
  PAYMENT_METHOD_LABELS,
} from '../../../../lib/menu-labels';
import { formatMoney } from '../../../../lib/money';
import { downloadText, reportCsv } from '../../../../lib/report-export';
import { qs, useApi } from '../../../../lib/use-api';

type Preset = 'today' | 'week' | 'month' | '30d' | 'year' | 'custom';
type Granularity = 'day' | 'week' | 'month';

const shift = (date: string, days: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

function presetRange(p: Exclude<Preset, 'custom'>): { from: string; to: string; g: Granularity } {
  const today = todayIn();
  const dow = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
  switch (p) {
    case 'today':
      return { from: today, to: today, g: 'day' };
    case 'week':
      return { from: shift(today, -dow), to: today, g: 'day' };
    case 'month':
      return { from: `${today.slice(0, 7)}-01`, to: today, g: 'day' };
    case '30d':
      return { from: shift(today, -29), to: today, g: 'day' };
    case 'year':
      return { from: `${today.slice(0, 4)}-01-01`, to: today, g: 'month' };
  }
}

/** A list of shares (amount + bar) for small breakdowns. */
function Breakdown({
  title,
  rows,
  empty,
}: {
  title: string;
  rows: { label: string; value: number; hint?: string }[];
  empty: string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <section className="rounded-card-lg border border-border bg-surface p-5">
      <h2 className="mb-4 font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">{empty}</p>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.label}>
              <div className="mb-1 flex justify-between gap-3 text-sm">
                <span>
                  {r.label}
                  {r.hint ? <span className="text-muted"> · {r.hint}</span> : null}
                </span>
                <span className="font-medium tabular-nums">{formatMoney(r.value)}</span>
              </div>
              <div className="h-2 rounded-full bg-surface-muted">
                <div
                  className="h-2 rounded-full"
                  style={{ width: `${(r.value / max) * 100}%`, background: 'var(--orb-series-1)' }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function ReportsPage() {
  const { can } = useSession();
  const { branches } = useBranches();
  const [preset, setPreset] = useState<Preset>('month');
  const [custom, setCustom] = useState(() => presetRange('month'));
  const [granularity, setGranularity] = useState<Granularity>('day');
  const [branchId, setBranchId] = useState('');

  const range = preset === 'custom' ? custom : presetRange(preset);
  const report = useApi<FinancialReport>(
    can('report.financial')
      ? `/reports/financial${qs({ from: range.from, to: range.to, granularity, branchId: branchId || undefined })}`
      : null,
  );
  const r = report.data;
  const cost = r ? r.expenses.purchaseMinor + r.expenses.operatingMinor : 0;
  const peak = useMemo(() => (r ? Math.max(1, ...r.byHour.map((h) => h.orders)) : 1), [r]);
  const live = range.to >= todayIn();
  const { reload } = report;

  // Keep a period that includes today current: refresh every minute and on tab focus.
  useEffect(() => {
    if (!live) return;
    const refresh = () => {
      if (document.visibilityState === 'visible') void reload();
    };
    const id = window.setInterval(refresh, 60_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [live, reload]);

  if (!can('report.financial')) return <ForbiddenState />;

  const choosePreset = (p: Preset) => {
    setPreset(p);
    if (p !== 'custom') setGranularity(presetRange(p).g);
    else setCustom(range);
  };

  return (
    <>
      <PageHeader
        title="Raporlar"
        description="Gelir, gider ve kâr; günlük, haftalık veya aylık. Gelir, alınan ödemelerden iadeler düşülerek hesaplanır (KDV dahil, bahşiş hariç)."
        actions={
          <div className="flex flex-wrap gap-2 print:hidden">
            {r ? (
              <>
                <button
                  type="button"
                  onClick={() =>
                    downloadText(
                      `cosmospos-rapor-${r.range.from}-${r.range.to}.csv`,
                      reportCsv(r, {
                        branch: branches.find((b) => b.id === branchId)?.name ?? 'Tüm şubeler',
                        method: (m) => PAYMENT_METHOD_LABELS[m] ?? m,
                        source: (x) => ORDER_SOURCE_LABELS[x] ?? x,
                        category: (c) => EXPENSE_CATEGORY_LABELS[c] ?? c,
                      }),
                      'text/csv;charset=utf-8',
                    )
                  }
                  className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-border bg-surface px-4 text-sm font-medium hover:bg-surface-muted"
                >
                  <Download className="size-4" aria-hidden /> Excel (CSV)
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-border bg-surface px-4 text-sm font-medium hover:bg-surface-muted"
                >
                  <Printer className="size-4" aria-hidden /> Yazdır / PDF
                </button>
              </>
            ) : null}
            {can('expense.manage') ? (
              <Link
                href="/app/expenses"
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-surface px-4 text-sm font-medium hover:bg-surface-muted"
              >
                <Receipt className="size-4" aria-hidden /> Giderler
              </Link>
            ) : null}
          </div>
        }
      />

      <div
        className="mb-6 flex flex-wrap items-end gap-3 print:hidden"
        role="group"
        aria-label="Rapor filtreleri"
      >
        <Select
          aria-label="Dönem"
          value={preset}
          onChange={(e) => choosePreset(e.target.value as Preset)}
          className="w-40!"
        >
          <option value="today">Bugün</option>
          <option value="week">Bu hafta</option>
          <option value="month">Bu ay</option>
          <option value="30d">Son 30 gün</option>
          <option value="year">Bu yıl</option>
          <option value="custom">Özel aralık</option>
        </Select>
        {preset === 'custom' ? (
          <>
            <Input
              type="date"
              aria-label="Başlangıç"
              value={custom.from}
              max={custom.to}
              onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))}
              className="w-40!"
            />
            <Input
              type="date"
              aria-label="Bitiş"
              value={custom.to}
              min={custom.from}
              max={todayIn()}
              onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))}
              className="w-40!"
            />
          </>
        ) : null}
        <Segmented
          label="Kırılım"
          value={granularity}
          onChange={setGranularity}
          options={[
            { value: 'day', label: 'Günlük' },
            { value: 'week', label: 'Haftalık' },
            { value: 'month', label: 'Aylık' },
          ]}
        />
        {branches.length > 1 ? (
          <Select
            aria-label="Şube"
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
            className="w-44"
          >
            <option value="">Tüm şubeler</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        ) : null}
      </div>

      {report.error ? (
        <ErrorState message={report.error.message} onRetry={report.reload} />
      ) : !r ? (
        <LoadingRows rows={8} />
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Net gelir"
              value={formatMoney(r.income.netMinor)}
              icon={Wallet}
              hint={
                r.income.refundMinor
                  ? `${formatMoney(r.income.grossMinor)} tahsilat − ${formatMoney(r.income.refundMinor)} iade`
                  : `KDV ${formatMoney(r.income.taxMinor)} dahil`
              }
            />
            <StatCard
              label="Toplam gider"
              value={formatMoney(cost)}
              icon={TrendingDown}
              tone="warning"
              hint={`Tedarik ${formatMoney(r.expenses.purchaseMinor)} · İşletme ${formatMoney(r.expenses.operatingMinor)}`}
            />
            <StatCard
              label="Net kâr"
              value={formatMoney(r.profitMinor)}
              icon={TrendingUp}
              tone={r.profitMinor < 0 ? 'danger' : 'success'}
              hint={
                r.income.netMinor
                  ? `Kâr marjı %${((r.profitMinor / r.income.netMinor) * 100).toLocaleString('tr-TR', { maximumFractionDigits: 1 })}`
                  : undefined
              }
            />
            <StatCard
              label="Sipariş"
              value={r.orders.count}
              icon={ShoppingBag}
              tone="info"
              hint={`Ortalama hesap ${formatMoney(r.orders.averageTicketMinor)}${r.orders.cancelled ? ` · ${r.orders.cancelled} iptal` : ''}`}
            />
          </div>

          <section className="rounded-card-lg border border-border bg-surface p-5">
            <h2 className="mb-4 font-semibold">Gelir ve gider</h2>
            <IncomeChart series={r.series} granularity={r.range.granularity} />
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-card-lg border border-border bg-surface p-5">
              <h2 className="mb-4 flex items-center gap-2 font-semibold">
                <ChefHat className="size-5 text-primary" aria-hidden /> Gıda maliyeti
              </h2>
              <dl className="grid grid-cols-3 gap-3 text-sm">
                <div>
                  <dt className="text-muted">Satılanların maliyeti</dt>
                  <dd className="text-lg font-semibold tabular-nums">
                    {formatMoney(r.foodCostMinor)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted">Ciroya oranı</dt>
                  <dd className="text-lg font-semibold tabular-nums">
                    {r.income.netMinor
                      ? `%${((r.foodCostMinor / r.income.netMinor) * 100).toLocaleString('tr-TR', { maximumFractionDigits: 1 })}`
                      : '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted">Fire</dt>
                  <dd className="text-lg font-semibold tabular-nums">
                    {formatMoney(r.expenses.wasteMinor)}
                  </dd>
                </div>
              </dl>
              <p className="mt-3 text-xs text-muted">
                Reçetelere göre hesaplanır; reçetesi olmayan ürünler dahil değildir. İndirimler:{' '}
                {formatMoney(r.income.discountMinor)}.
              </p>
            </section>
            <Breakdown
              title="İşletme giderleri"
              empty="Bu dönemde işletme gideri girilmedi."
              rows={r.expenses.byCategory.map((c) => ({
                label: EXPENSE_CATEGORY_LABELS[c.category] ?? c.category,
                value: c.amountMinor,
              }))}
            />
            <Breakdown
              title="Ödeme yöntemleri"
              empty="Bu dönemde tahsilat yok."
              rows={r.byMethod.map((m) => ({
                label: PAYMENT_METHOD_LABELS[m.method] ?? m.method,
                value: m.amountMinor,
                hint: `${m.count} ödeme`,
              }))}
            />
            <Breakdown
              title="Sipariş kaynakları"
              empty="Bu dönemde sipariş yok."
              rows={r.bySource.map((s) => ({
                label: ORDER_SOURCE_LABELS[s.source] ?? s.source,
                value: s.amountMinor,
                hint: `${s.orders} sipariş`,
              }))}
            />
          </div>

          <section className="rounded-card-lg border border-border bg-surface p-5">
            <h2 className="font-semibold">Personel performansı</h2>
            <p className="mb-4 text-xs text-muted">
              Garson ve kasanın girdiği siparişler ile masaya yapılan servisler. QR ve online
              siparişler sayılmaz.
            </p>
            {r.byStaff.length === 0 ? (
              <p className="text-sm text-muted">Bu dönemde personel kaydı yok.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-xl text-sm">
                  <caption className="sr-only">Personel performansı</caption>
                  <thead className="text-left text-xs text-muted">
                    <tr>
                      <th scope="col" className="pb-2 font-medium">
                        Personel
                      </th>
                      <th scope="col" className="pb-2 text-right font-medium">
                        Sipariş
                      </th>
                      <th scope="col" className="pb-2 text-right font-medium">
                        Tutar
                      </th>
                      <th scope="col" className="pb-2 text-right font-medium">
                        Sipariş başına
                      </th>
                      <th scope="col" className="pb-2 text-right font-medium">
                        Servis edilen ürün
                      </th>
                      <th scope="col" className="pb-2 text-right font-medium">
                        Ort. servis süresi
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {r.byStaff.map((s) => (
                      <tr key={s.userId}>
                        <td className="py-2">{s.name}</td>
                        <td className="py-2 text-right tabular-nums">{s.orders}</td>
                        <td className="py-2 text-right tabular-nums">
                          {formatMoney(s.amountMinor)}
                        </td>
                        <td className="py-2 text-right tabular-nums">
                          {s.orders ? formatMoney(s.averageMinor) : '—'}
                        </td>
                        <td className="py-2 text-right tabular-nums">{s.served}</td>
                        <td className="py-2 text-right tabular-nums">
                          {s.avgServeSeconds === null
                            ? '—'
                            : s.avgServeSeconds < 60
                              ? '1 dk altı'
                              : `${Math.round(s.avgServeSeconds / 60)} dk`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-card-lg border border-border bg-surface p-5">
              <h2 className="mb-4 font-semibold">En çok satanlar</h2>
              {r.topProducts.length === 0 ? (
                <p className="text-sm text-muted">Bu dönemde satış yok.</p>
              ) : (
                <table className="w-full text-sm">
                  <caption className="sr-only">En çok satan ürünler</caption>
                  <thead className="text-left text-xs text-muted">
                    <tr>
                      <th scope="col" className="pb-2 font-medium">
                        Ürün
                      </th>
                      <th scope="col" className="pb-2 text-right font-medium">
                        Adet
                      </th>
                      <th scope="col" className="pb-2 text-right font-medium">
                        Tutar
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {r.topProducts.map((p) => (
                      <tr key={p.name}>
                        <td className="py-2">{p.name}</td>
                        <td className="py-2 text-right tabular-nums">{p.quantity}</td>
                        <td className="py-2 text-right tabular-nums">
                          {formatMoney(p.amountMinor)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
            <section className="rounded-card-lg border border-border bg-surface p-5">
              <h2 className="mb-4 flex items-center gap-2 font-semibold">
                <BarChart3 className="size-5 text-primary" aria-hidden /> Saatlere göre sipariş
              </h2>
              <div
                className="flex h-32 items-end gap-0.5"
                role="img"
                aria-label="Saatlere göre sipariş sayısı"
              >
                {r.byHour.map((h) => (
                  <div
                    key={h.hour}
                    className="group relative flex h-full flex-1 items-end"
                    title={`${h.hour}:00 · ${h.orders} sipariş`}
                  >
                    <div
                      className="w-full rounded-t-[3px]"
                      style={{
                        height: `${(h.orders / peak) * 100}%`,
                        minHeight: h.orders ? 2 : 0,
                        background: 'var(--orb-series-1)',
                      }}
                    />
                  </div>
                ))}
              </div>
              <div className="mt-1 flex justify-between text-xs text-muted">
                <span>00</span>
                <span>06</span>
                <span>12</span>
                <span>18</span>
                <span>23</span>
              </div>
            </section>
          </div>
        </div>
      )}
    </>
  );
}
