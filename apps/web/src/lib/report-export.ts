import type { FinancialReport } from '@cosmospos/types';

const BOM = String.fromCharCode(0xfeff);

type Cell = string | number | null;

/** Lira with a decimal comma, as Turkish Excel reads it ("1234,50"). */
const tl = (minor: number) => (minor / 100).toFixed(2).replace('.', ',');

/** Excel opens formulas from CSV: a leading =, +, - or @ is defused (CSV injection). */
const cell = (v: Cell) => {
  if (v === null) return '';
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/**
 * Financial report as CSV for Excel: semicolon separated with a UTF-8 BOM so Turkish
 * characters and decimal commas open correctly. Amounts are TL, KDV included.
 */
export function reportCsv(
  r: FinancialReport,
  labels: {
    branch: string;
    method: (m: string) => string;
    source: (s: string) => string;
    category: (c: string) => string;
  },
): string {
  const rows: Cell[][] = [
    ['CosmosPos finansal rapor'],
    ['Dönem', `${r.range.from} – ${r.range.to}`],
    ['Şube', labels.branch],
    ['Saat dilimi', r.range.timezone],
    [],
    ['Özet', 'Tutar (TL)'],
    ['Brüt gelir', tl(r.income.grossMinor)],
    ['İadeler', tl(r.income.refundMinor)],
    ['Net gelir', tl(r.income.netMinor)],
    ['KDV', tl(r.income.taxMinor)],
    ['İndirimler', tl(r.income.discountMinor)],
    ['Bahşiş (ciroya dahil değil)', tl(r.income.tipMinor)],
    ['Stok alımları', tl(r.expenses.purchaseMinor)],
    ['İşletme giderleri', tl(r.expenses.operatingMinor)],
    ['Kâr', tl(r.profitMinor)],
    ['Satılan ürünlerin reçete maliyeti', tl(r.foodCostMinor)],
    ['Fire maliyeti', tl(r.expenses.wasteMinor)],
    ['Sipariş', r.orders.count],
    ['İptal edilen sipariş', r.orders.cancelled],
    ['Ortalama adisyon', tl(r.orders.averageTicketMinor)],
    [],
    ['Dönem başı', 'Gelir (TL)', 'Alım (TL)', 'Gider (TL)', 'Kâr (TL)', 'Sipariş'],
    ...r.series.map((b) => [
      b.start,
      tl(b.incomeMinor),
      tl(b.purchaseMinor),
      tl(b.expenseMinor),
      tl(b.profitMinor),
      b.orders,
    ]),
    [],
    ['Ödeme yöntemi', 'Tutar (TL)', 'Adet'],
    ...r.byMethod.map((m) => [labels.method(m.method), tl(m.amountMinor), m.count]),
    [],
    ['Sipariş kaynağı', 'Sipariş', 'Tutar (TL)'],
    ...r.bySource.map((s) => [labels.source(s.source), s.orders, tl(s.amountMinor)]),
    [],
    ['Gider türü', 'Tutar (TL)'],
    ...r.expenses.byCategory.map((c) => [labels.category(c.category), tl(c.amountMinor)]),
    [],
    ['En çok satan ürünler', 'Adet', 'Tutar (TL)'],
    ...r.topProducts.map((p) => [p.name, p.quantity, tl(p.amountMinor)]),
    [],
    ['Personel', 'Sipariş', 'Tutar (TL)', 'Ortalama (TL)', 'Servis'],
    ...r.byStaff.map((s) => [s.name, s.orders, tl(s.amountMinor), tl(s.averageMinor), s.served]),
  ];
  return `${BOM}${rows.map((row) => row.map(cell).join(';')).join('\r\n')}\r\n`;
}

export function downloadText(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
