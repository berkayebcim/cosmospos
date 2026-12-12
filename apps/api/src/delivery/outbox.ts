import type { Prisma } from '../generated/prisma/client.js';
import type { Tx } from '../prisma/prisma.service.js';
import type { DeliveryAction, PlatformRef } from './adapters.js';

/** Platform reference of an order that arrived through the platform's own API. */
export const platformRef = (deliveryInfo: Prisma.JsonValue): PlatformRef | null =>
  (deliveryInfo as { platform?: PlatformRef } | null)?.platform ?? null;

/**
 * Queues a status update for the order's platform inside the caller's transaction. Orders
 * keyed in by staff (or sent by an integrator) have no platform reference: the update is
 * only listed as a reminder, never sent.
 */
export async function enqueueDelivery(
  tx: Tx,
  orderId: string,
  action: DeliveryAction,
  payload: Prisma.InputJsonObject = {},
): Promise<void> {
  const o = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    select: { tenantId: true, channelId: true, deliveryInfo: true },
  });
  if (!o.channelId) return;
  const sendable = platformRef(o.deliveryInfo) !== null;
  // These two are only useful to a connected platform.
  if (!sendable && (action === 'ready' || action === 'delivered')) return;
  await tx.deliveryOutbox.createMany({
    data: {
      tenantId: o.tenantId,
      channelId: o.channelId,
      orderId,
      action,
      payload,
      status: sendable ? 'pending' : 'waiting_adapter',
    },
    skipDuplicates: true,
  });
}
