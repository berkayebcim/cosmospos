import { describe, expect, it } from 'vitest';
import { BasketError, buildBasket, type BasketCheck } from './basket.js';

const DEPTS: Record<string, number> = { '1000': 1, '2000': 2 };
const base = (over: Partial<BasketCheck> = {}): BasketCheck => ({
  checkNumber: 7,
  currency: 'TRY',
  status: 'paid',
  totalMinor: 84000,
  paidMinor: 84000,
  discountMinor: 0,
  serviceChargeMinor: 0,
  refundedMinor: 0,
  lines: [
    { name: 'Burger', quantity: 2, amountMinor: 60000, taxRateBps: 1000 },
    { name: 'Bira', quantity: 2, amountMinor: 24000, taxRateBps: 2000 },
  ],
  payments: [
    { method: 'cash', status: 'succeeded', amountMinor: 40000, refundedMinor: 0 },
    { method: 'card_manual', status: 'succeeded', amountMinor: 44000, refundedMinor: 0 },
  ],
  ...over,
});

describe('fiscal basket', () => {
  it('maps lines to departments and payments to cash/card', () => {
    expect(buildBasket(base(), DEPTS)).toEqual({
      version: 1,
      currency: 'TRY',
      checkNumber: 7,
      lines: [
        {
          name: 'Burger',
          quantity: 2,
          unitPriceMinor: 30000,
          amountMinor: 60000,
          taxRateBps: 1000,
          department: 1,
        },
        {
          name: 'Bira',
          quantity: 2,
          unitPriceMinor: 12000,
          amountMinor: 24000,
          taxRateBps: 2000,
          department: 2,
        },
      ],
      discountMinor: 0,
      totalMinor: 84000,
      payments: [
        { type: 'cash', amountMinor: 40000 },
        { type: 'card', amountMinor: 44000 },
      ],
    });
  });

  it('splits a line whose amount does not divide by its quantity', () => {
    const b = buildBasket(
      base({
        totalMinor: 100000,
        lines: [{ name: 'Çay', quantity: 3, amountMinor: 100000, taxRateBps: 1000 }],
        payments: [{ method: 'cash', status: 'succeeded', amountMinor: 100000, refundedMinor: 0 }],
      }),
      DEPTS,
    );
    expect(b.lines.map((l) => [l.quantity, l.unitPriceMinor])).toEqual([
      [2, 33333],
      [1, 33334],
    ]);
    expect(b.lines.reduce((s, l) => s + l.amountMinor, 0)).toBe(100000);
  });

  it('keeps a subtotal discount and skips failed payments and free items', () => {
    const b = buildBasket(
      base({
        totalMinor: 74000,
        discountMinor: 10000,
        lines: [...base().lines, { name: 'İkram', quantity: 1, amountMinor: 0, taxRateBps: 500 }],
        payments: [
          { method: 'card_manual', status: 'failed', amountMinor: 74000, refundedMinor: 0 },
          { method: 'online', status: 'succeeded', amountMinor: 74000, refundedMinor: 0 },
        ],
      }),
      DEPTS,
    );
    expect(b.lines).toHaveLength(2);
    expect(b.discountMinor).toBe(10000);
    expect(b.payments).toEqual([{ type: 'other', amountMinor: 74000 }]);
  });

  it('refuses what a register cannot print correctly', () => {
    const err = (c: BasketCheck, d = DEPTS) => {
      try {
        buildBasket(c, d);
      } catch (e) {
        expect(e).toBeInstanceOf(BasketError);
        return (e as Error).message;
      }
      throw new Error('expected a BasketError');
    };
    expect(err(base({ status: 'partially_paid' }))).toMatch(/tamamı ödenmiş/);
    expect(err(base({ refundedMinor: 100 }))).toMatch(/İade/);
    expect(err(base({ serviceChargeMinor: 500 }))).toMatch(/Servis ücreti/);
    expect(err(base(), { '1000': 1 })).toMatch(/%20 KDV için departman/);
    expect(err(base({ totalMinor: 83000 }))).toMatch(/satırlarla tutmuyor/);
    expect(
      err(
        base({
          payments: [{ method: 'cash', status: 'succeeded', amountMinor: 80000, refundedMinor: 0 }],
        }),
      ),
    ).toMatch(/Ödemeler/);
  });
});
