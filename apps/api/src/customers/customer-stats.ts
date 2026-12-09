import type { Tx } from '../prisma/prisma.service.js';

export interface CustomerStats {
  /** Distinct checks (visits) with at least one valid order. */
  visits: number;
  spentMinor: number;
  firstVisitAt: string | null;
  lastVisitAt: string | null;
  topProducts: { name: string; quantity: number }[];
}

const VALID = {
  notIn: ['draft', 'cancelled', 'rejected'] as ('draft' | 'cancelled' | 'rejected')[],
};

/** Visit history of a customer: counts only orders that were not cancelled or rejected. */
export async function customerStats(tx: Tx, customerId: string): Promise<CustomerStats> {
  const [orders, items] = await Promise.all([
    tx.order.findMany({
      where: { customerId, status: VALID },
      select: { checkId: true, id: true, totalMinor: true, placedAt: true, createdAt: true },
    }),
    tx.orderItem.findMany({
      where: { order: { customerId, status: VALID }, status: { notIn: ['cancelled', 'rejected'] } },
      select: { productName: true, quantity: true },
    }),
  ]);
  const times = orders.map((o) => (o.placedAt ?? o.createdAt).getTime()).sort((a, b) => a - b);
  const qty = new Map<string, number>();
  for (const i of items) qty.set(i.productName, (qty.get(i.productName) ?? 0) + i.quantity);
  return {
    visits: new Set(orders.map((o) => o.checkId ?? o.id)).size,
    spentMinor: orders.reduce((s, o) => s + o.totalMinor, 0),
    firstVisitAt: times.length ? new Date(times[0]!).toISOString() : null,
    lastVisitAt: times.length ? new Date(times.at(-1)!).toISOString() : null,
    topProducts: [...qty.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, quantity]) => ({ name, quantity })),
  };
}
