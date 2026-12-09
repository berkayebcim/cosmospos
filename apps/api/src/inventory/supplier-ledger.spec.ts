import { describe, expect, it } from 'vitest';
import { ledgerTotals } from './supplier-ledger.js';

describe('ledgerTotals', () => {
  const today = '2026-12-09';
  it('balance = invoices − payments; payments settle the oldest due first', () => {
    const r = ledgerTotals(
      [
        { type: 'invoice', amountMinor: 10000, occurredOn: '2026-11-01', dueOn: '2026-11-30' },
        { type: 'invoice', amountMinor: 5000, occurredOn: '2026-12-01', dueOn: '2026-12-31' },
        { type: 'payment', amountMinor: 4000, occurredOn: '2026-12-05', dueOn: null },
      ],
      today,
    );
    expect(r).toEqual({
      invoicedMinor: 15000,
      paidMinor: 4000,
      balanceMinor: 11000,
      overdueMinor: 6000,
    });
  });

  it('an invoice without due date is due on its own date; overpayment is credit', () => {
    const r = ledgerTotals(
      [
        { type: 'invoice', amountMinor: 3000, occurredOn: '2026-12-01', dueOn: null },
        { type: 'payment', amountMinor: 5000, occurredOn: '2026-12-02', dueOn: null },
      ],
      today,
    );
    expect(r).toEqual({
      invoicedMinor: 3000,
      paidMinor: 5000,
      balanceMinor: -2000,
      overdueMinor: 0,
    });
  });
});
