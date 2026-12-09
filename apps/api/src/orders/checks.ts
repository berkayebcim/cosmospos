import type { OrderStatus } from '@cosmospos/types';
import type { Tx } from '../prisma/prisma.service.js';

/**
 * Recomputes a check's totals from its (non-voided) lines and adjustments.
 * Amounts are tax-inclusive: total = lines − discounts + service charge.
 * A discount lowers the tax base proportionally, so the reported tax is the
 * tax contained in what the guest actually pays for the lines.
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
  const lineTax = lines._sum.taxMinor ?? 0;
  const sum = (type: 'discount' | 'service_charge' | 'discount_reversal') =>
    adjustments.find((a) => a.type === type)?._sum.amountMinor ?? 0;
  const discount = Math.max(0, Math.min(sum('discount') - sum('discount_reversal'), subtotal));
  const service = sum('service_charge');
  const tax = subtotal > 0 ? Math.round((lineTax * (subtotal - discount)) / subtotal) : 0;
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

const FINISHED: OrderStatus[] = ['served', 'completed', 'cancelled', 'rejected'];

/**
 * Closes a table session once nothing is left to pay or to serve: served
 * orders become completed (with history), the session closes and the table
 * is free again. Called after a payment and after the waiter serves items.
 * Returns true when the session was closed.
 */
export async function settleSession(
  tx: Tx,
  tenantId: string,
  sessionId: string,
  actorUserId: string | null,
): Promise<boolean> {
  const session = await tx.tableSession.findUnique({
    where: { id: sessionId },
    select: {
      status: true,
      tableId: true,
      checks: { select: { status: true, totalMinor: true } },
      orders: { select: { id: true, status: true } },
    },
  });
  if (!session || session.status !== 'open') return false;
  const unpaid = session.checks.some(
    (c) => (c.status === 'open' || c.status === 'partially_paid') && c.totalMinor > 0,
  );
  const cooking = session.orders.some((o) => !FINISHED.includes(o.status));
  if (unpaid || cooking) return false;

  const now = new Date();
  for (const o of session.orders.filter((x) => x.status === 'served')) {
    await tx.order.update({ where: { id: o.id }, data: { status: 'completed', completedAt: now } });
    await tx.orderStatusHistory.create({
      data: {
        tenantId,
        orderId: o.id,
        fromStatus: 'served',
        toStatus: 'completed',
        actorType: actorUserId ? 'user' : 'system',
        actorUserId,
      },
    });
  }
  // Checks left open with nothing on them (everything voided / cancelled) are closed too.
  await tx.check.updateMany({
    where: { tableSessionId: sessionId, status: { in: ['open', 'partially_paid', 'paid'] } },
    data: { status: 'closed', closedAt: now, closedById: actorUserId },
  });
  await tx.tableSession.update({
    where: { id: sessionId },
    data: { status: 'closed', closedAt: now, closedById: actorUserId },
  });
  await tx.diningTable.update({ where: { id: session.tableId }, data: { status: 'available' } });
  return true;
}
