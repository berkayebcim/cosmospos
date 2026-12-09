import type { Tx } from '../prisma/prisma.service.js';

/**
 * Recomputes a check's totals from its (non-voided) lines and adjustments.
 * Amounts are tax-inclusive: total = lines − discounts + service charge.
 */
export async function recalcCheck(tx: Tx, checkId: string): Promise<void> {
  const [lines, adjustments] = await Promise.all([
    tx.checkItem.aggregate({
      where: { checkId, isVoided: false },
      _sum: { amountMinor: true, taxMinor: true },
    }),
    tx.checkAdjustment.groupBy({ by: ['type'], where: { checkId }, _sum: { amountMinor: true } }),
  ]);
  const subtotal = lines._sum.amountMinor ?? 0;
  const tax = lines._sum.taxMinor ?? 0;
  const sum = (type: 'discount' | 'service_charge') =>
    adjustments.find((a) => a.type === type)?._sum.amountMinor ?? 0;
  const discount = Math.min(sum('discount'), subtotal);
  const service = sum('service_charge');
  await tx.check.update({
    where: { id: checkId },
    data: {
      subtotalMinor: subtotal,
      taxMinor: tax,
      discountMinor: discount,
      serviceChargeMinor: service,
      totalMinor: subtotal - discount + service,
    },
  });
}
