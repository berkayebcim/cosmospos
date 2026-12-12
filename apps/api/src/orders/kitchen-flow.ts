import { canTransitionOrder, canTransitionTicket } from '@cosmospos/shared';
import type { KitchenTicketStatus, OrderStatus } from '@cosmospos/types';
import { enqueueDelivery } from '../delivery/outbox.js';
import type { Tx } from '../prisma/prisma.service.js';

/** Standard stations created for a branch that has none (same set as the demo seed). */
export const DEFAULT_STATIONS = [
  { name: 'Sıcak Mutfak', type: 'hot' },
  { name: 'Soğuk Mutfak', type: 'cold' },
  { name: 'Bar / İçecek', type: 'beverage' },
  { name: 'Tatlı', type: 'dessert' },
] as const;

export async function ensureStations(tx: Tx, tenantId: string, branchId: string): Promise<void> {
  const count = await tx.kitchenStation.count({ where: { branchId } });
  if (count > 0) return;
  await tx.kitchenStation.createMany({
    data: DEFAULT_STATIONS.map((s, i) => ({ tenantId, branchId, ...s, sortOrder: i })),
    skipDuplicates: true,
  });
}

/**
 * Splits an accepted order into one kitchen ticket per station. Items go to
 * the active station of their type; types without a station (e.g. "other")
 * go to the first active station, so nothing is ever left unrouted.
 */
export async function routeToKitchen(tx: Tx, tenantId: string, branchId: string, orderId: string) {
  await ensureStations(tx, tenantId, branchId);
  let stations = await tx.kitchenStation.findMany({
    where: { branchId, isActive: true },
    orderBy: { sortOrder: 'asc' },
    select: { id: true, type: true },
  });
  if (stations.length === 0) {
    // Every station was switched off: fall back to all of them rather than lose the order.
    stations = await tx.kitchenStation.findMany({
      where: { branchId },
      orderBy: { sortOrder: 'asc' },
      select: { id: true, type: true },
    });
  }
  const items = await tx.orderItem.findMany({
    where: { orderId, status: { in: ['pending', 'accepted'] }, kitchenItem: null },
    select: { id: true, stationType: true },
  });
  const byStation = new Map<string, string[]>();
  for (const item of items) {
    const station = stations.find((s) => s.type === item.stationType) ?? stations[0]!;
    byStation.set(station.id, [...(byStation.get(station.id) ?? []), item.id]);
  }
  const now = new Date();
  for (const [stationId, itemIds] of byStation) {
    const ticket = await tx.kitchenTicket.create({
      data: { tenantId, branchId, orderId, stationId, status: 'accepted', acceptedAt: now },
      select: { id: true },
    });
    await tx.kitchenTicketItem.createMany({
      data: itemIds.map((orderItemId) => ({ ticketId: ticket.id, orderItemId })),
    });
  }
}

const PROGRESS: OrderStatus[] = [
  'accepted',
  'preparing',
  'partially_ready',
  'ready',
  'picked_up',
  'served',
];

/**
 * Moves the order forward to match its items (never backwards), writing one
 * history row per step so the timeline stays complete.
 */
export async function syncOrderStatus(
  tx: Tx,
  tenantId: string,
  orderId: string,
  actorUserId: string | null,
): Promise<OrderStatus> {
  const order = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    select: { status: true },
  });
  const items = await tx.orderItem.findMany({
    where: { orderId, status: { notIn: ['cancelled', 'rejected'] } },
    select: { status: true },
  });
  if (items.length === 0 || !PROGRESS.includes(order.status)) return order.status;
  const done = (s: string) => s === 'ready' || s === 'picked_up' || s === 'served';
  const all = (...st: string[]) => items.every((i) => st.includes(i.status));
  const target: OrderStatus = all('served')
    ? 'served'
    : all('picked_up', 'served')
      ? 'picked_up'
      : items.every((i) => done(i.status))
        ? 'ready'
        : items.some((i) => done(i.status))
          ? 'partially_ready'
          : items.some((i) => i.status === 'preparing')
            ? 'preparing'
            : 'accepted';

  let current = order.status;
  const goal = PROGRESS.indexOf(target);
  while (PROGRESS.indexOf(current) < goal) {
    // Next allowed step towards the goal (accepted → preparing → partially_ready / ready).
    const next = PROGRESS.slice(PROGRESS.indexOf(current) + 1, goal + 1)
      .reverse()
      .find((s) => canTransitionOrder(current, s))!;
    await tx.orderStatusHistory.create({
      data: {
        tenantId,
        orderId,
        fromStatus: current,
        toStatus: next,
        actorType: actorUserId ? 'user' : 'system',
        actorUserId,
      },
    });
    current = next;
  }
  if (current !== order.status) {
    await tx.order.update({
      where: { id: orderId },
      data: {
        status: current,
        ...(current === 'ready' ? { readyAt: new Date() } : {}),
        ...(current === 'served' ? { servedAt: new Date() } : {}),
      },
    });
    if (target === 'ready') await enqueueDelivery(tx, orderId, 'ready');
  }
  return current;
}

/** Ticket status from its items, stepping through allowed transitions. */
export async function syncTicketStatus(tx: Tx, ticketId: string): Promise<KitchenTicketStatus> {
  const ticket = await tx.kitchenTicket.findUniqueOrThrow({
    where: { id: ticketId },
    select: { status: true, items: { select: { status: true } } },
  });
  const live = ticket.items.filter((i) => i.status !== 'cancelled' && i.status !== 'rejected');
  if (live.length === 0) return ticket.status;
  const target: KitchenTicketStatus = live.every((i) => i.status === 'ready')
    ? 'ready'
    : live.some((i) => i.status === 'ready')
      ? 'partially_ready'
      : live.some((i) => i.status === 'preparing')
        ? 'preparing'
        : ticket.status;
  let current = ticket.status;
  const order: KitchenTicketStatus[] = ['accepted', 'preparing', 'partially_ready', 'ready'];
  while (order.indexOf(current) < order.indexOf(target)) {
    const next = order
      .slice(order.indexOf(current) + 1, order.indexOf(target) + 1)
      .reverse()
      .find((s) => canTransitionTicket(current, s))!;
    current = next;
  }
  if (current !== ticket.status) {
    const now = new Date();
    await tx.kitchenTicket.update({
      where: { id: ticketId },
      data: {
        status: current,
        ...(current === 'ready' ? { readyAt: now } : {}),
      },
    });
  }
  return current;
}
