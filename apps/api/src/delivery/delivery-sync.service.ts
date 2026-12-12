import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { API_ENV, type ApiEnv } from '../config/env.js';
import type { DeliveryChannel } from '../generated/prisma/client.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DELIVERY_ADAPTERS, PlatformError, type DeliveryAction } from './adapters.js';
import { DeliveryService, PROVIDER_NAMES } from './delivery.service.js';
import { platformRef } from './outbox.js';

const TICK_MS = 10_000;
/** Orders are fetched every third tick (30 s), statuses sent on every tick. */
const POLL_EVERY = 3;
const MAX_ATTEMPTS = 8;
const ACTION_LABELS: Record<DeliveryAction, string> = {
  accept: 'kabul',
  reject: 'ret',
  ready: 'hazır',
  picked_up: 'kurye teslimi',
  delivered: 'teslim edildi',
};

/** Background traffic with the platforms: fetch new orders, deliver queued status updates. */
@Injectable()
export class DeliverySyncService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DeliverySyncService.name);
  private timer: NodeJS.Timeout | undefined;
  private tick = 0;
  private busy = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly delivery: DeliveryService,
    private readonly notifications: NotificationsService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  onModuleInit(): void {
    if (this.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.run(), TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  private async run(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.flush();
      if (this.tick++ % POLL_EVERY === 0) await this.poll();
    } catch (err) {
      this.logger.error(err);
    } finally {
      this.busy = false;
    }
  }

  // --- orders in -------------------------------------------------------------------------

  /** `tenantId` narrows the run to one business (tests). */
  async poll(tenantId?: string): Promise<void> {
    const channels = await this.prisma.withSystem((tx) =>
      tx.deliveryChannel.findMany({
        where: {
          ...(tenantId ? { tenantId } : {}),
          status: 'active',
          encryptedCredentials: { not: null },
          provider: { in: ['trendyol', 'getir'] },
          branch: { isActive: true, deletedAt: null },
          tenant: { status: { in: ['active', 'trial'] } },
        },
      }),
    );
    // One slow platform must not hold up the other restaurants.
    await Promise.all(channels.map((c) => this.pollChannel(c)));
  }

  private async pollChannel(c: DeliveryChannel): Promise<void> {
    const adapter = DELIVERY_ADAPTERS[c.provider];
    if (!adapter?.poll) return;
    let found: Awaited<ReturnType<NonNullable<typeof adapter.poll>>>;
    try {
      found = await adapter.poll(this.delivery.access(c));
    } catch (err) {
      await this.delivery.channelError(c.tenantId, c.id, (err as Error).message);
      return;
    }
    const ids = [...found.orders.map((o) => o.externalOrderId), ...found.cancelled];
    const known = new Set(
      (ids.length
        ? await this.prisma.withTenant(c.tenantId, (tx) =>
            tx.order.findMany({
              where: { channelId: c.id, externalOrderId: { in: ids } },
              select: { externalOrderId: true },
            }),
          )
        : []
      ).map((o) => o.externalOrderId),
    );
    for (const order of found.orders) {
      if (known.has(order.externalOrderId)) continue;
      try {
        await this.delivery.ingest(c.tenantId, c.id, order);
      } catch (err) {
        // ingest() has already told the restaurant; the order is tried again next time.
        this.logger.warn(`Order ${order.externalOrderId} not taken: ${(err as Error).message}`);
      }
    }
    for (const id of found.cancelled) {
      if (!known.has(id)) continue;
      try {
        await this.delivery.platformCancel(c.tenantId, c.id, id, 'Platform iptal etti');
      } catch (err) {
        this.logger.warn(`Cancellation of ${id} failed: ${(err as Error).message}`);
      }
    }
  }

  // --- statuses out ----------------------------------------------------------------------

  async flush(tenantId?: string): Promise<void> {
    // Claims rows so that two API instances never send the same update. Updates of one
    // order go out in order: a later one waits for the earlier one.
    const rows = await this.prisma.withSystem(
      (tx) => tx.$queryRaw<{ id: string; tenant_id: string }[]>`
        UPDATE delivery_outbox SET
          attempts = attempts + 1,
          next_attempt_at = now() + LEAST(power(2, attempts) * 15, 900) * interval '1 second'
        WHERE id IN (
          SELECT o.id FROM delivery_outbox o
          WHERE o.status = 'pending' AND o.next_attempt_at <= now()
            AND (${tenantId ?? null}::uuid IS NULL OR o.tenant_id = ${tenantId ?? null}::uuid)
            AND NOT EXISTS (
              SELECT 1 FROM delivery_outbox e
              WHERE e.order_id = o.order_id AND e.status = 'pending' AND e.created_at < o.created_at
            )
          ORDER BY o.created_at LIMIT 50 FOR UPDATE SKIP LOCKED
        )
        RETURNING id, tenant_id`,
    );
    await Promise.all(rows.map((r) => this.send(r.tenant_id, r.id)));
  }

  private async send(tenantId: string, id: string): Promise<void> {
    const row = await this.prisma.withTenant(tenantId, (tx) =>
      tx.deliveryOutbox.findUniqueOrThrow({
        where: { id },
        include: {
          channel: true,
          order: {
            select: { id: true, orderNumber: true, externalOrderId: true, deliveryInfo: true },
          },
        },
      }),
    );
    const { channel, order } = row;
    const action = row.action as DeliveryAction;
    const payload = (row.payload ?? {}) as { reason?: string; reasonId?: string };
    const ref = platformRef(order.deliveryInfo);
    const adapter = DELIVERY_ADAPTERS[channel.provider];
    let error: string | null = null;
    let final = row.attempts >= MAX_ATTEMPTS;
    try {
      if (!adapter || !ref || !channel.encryptedCredentials) {
        throw new PlatformError('Platform anahtarları silinmiş.', true);
      }
      await adapter.send(this.delivery.access(channel), {
        action,
        orderId: order.id,
        externalOrderId: order.externalOrderId!,
        ref,
        minutes: channel.prepMinutes,
        reason: payload.reason ?? null,
        reasonId: payload.reasonId ?? null,
      });
    } catch (err) {
      error = (err as Error).message.slice(0, 500);
      if (err instanceof PlatformError) final ||= err.permanent;
      else this.logger.error(err);
    }
    await this.prisma.withTenant(tenantId, async (tx) => {
      if (error === null) {
        await tx.deliveryOutbox.update({
          where: { id },
          data: { status: 'sent', sentAt: new Date(), lastError: null },
        });
        return;
      }
      await tx.deliveryOutbox.update({
        where: { id },
        data: { status: final ? 'failed' : 'pending', lastError: error },
      });
      if (!final) return;
      await tx.deliveryChannel.update({
        where: { id: channel.id },
        data: { lastError: error, lastErrorAt: new Date() },
      });
      await this.notifications.notifyUsers(
        tx,
        await this.notifications.tenantUsersWith(tx, tenantId, 'delivery.manage'),
        {
          tenantId,
          branchId: channel.branchId,
          type: 'system',
          title: `${PROVIDER_NAMES[channel.provider]}: sipariş ${order.orderNumber} “${ACTION_LABELS[action]}” bildirilemedi`,
          body: `${error} Siparişi platformun kendi ekranından güncelleyin.`,
          data: { href: '/app/delivery' },
        },
      );
    });
  }
}
