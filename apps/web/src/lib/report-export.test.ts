import { describe, expect, it } from 'vitest';
import type { FinancialReport } from '@cosmospos/types';
import { reportCsv } from './report-export';

const report = {
  range: { from: '2026-12-01', to: '2026-12-10', timezone: 'Europe/Istanbul', granularity: 'day' },
  income: {
    grossMinor: 123450,
    refundMinor: 0,
    netMinor: 123450,
    tipMinor: 0,
    taxMinor: 9000,
    discountMinor: 0,
  },
  expenses: { purchaseMinor: 0, operatingMinor: 5000, byCategory: [], wasteMinor: 0 },
  profitMinor: 118450,
  foodCostMinor: 0,
  orders: { count: 3, cancelled: 0, averageTicketMinor: 41150 },
  series: [],
  byMethod: [{ method: 'cash', amountMinor: 123450, count: 3 }],
  bySource: [],
  topProducts: [{ name: '=HYPERLINK("x");Çiğ köfte', quantity: 2, amountMinor: 5000 }],
  byStaff: [],
  byHour: [],
} as unknown as FinancialReport;

describe('reportCsv', () => {
  const csv = reportCsv(report, {
    branch: 'Tüm şubeler',
    method: (m) => (m === 'cash' ? 'Nakit' : m),
    source: (s) => s,
    category: (c) => c,
  });

  it('opens in Turkish Excel: BOM, semicolons, decimal comma', () => {
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toContain('Brüt gelir;1234,50');
    expect(csv).toContain('Nakit;1234,50;3');
  });

  it('defuses formulas and quotes separators in names', () => {
    expect(csv).toContain(`"'=HYPERLINK(""x"");Çiğ köfte";2;50,00`);
  });
});
