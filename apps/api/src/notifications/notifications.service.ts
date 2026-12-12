import { Injectable, NotFoundException } from '@nestjs/common';
import type { z } from 'zod';
import type { Paginated } from '@cosmospos/types';
import type { notificationQuerySchema } from '@cosmospos/validation';
import type { AuthContext } from '../auth/auth-context.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';

export interface NewNotification {
  tenantId: string | null;
  branchId?: string | null;
  type: 'system' | 'subscription_expiring' | 'stock_low' | 'payment_succeeded' | 'payment_failed';
  title: string;
  body?: string | null;
  data?: Prisma.InputJsonValue;
}

/**
 * Per-user in-app notifications. Phase 3 delivers user-addressed
 * notifications (support access requests, account events); branch broadcasts
 * by permission and real-time delivery arrive with Phase 11.
 */
@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Inside the caller's transaction: one row per recipient. */
  async notifyUsers(tx: Tx, userIds: readonly string[], n: NewNotification): Promise<void> {
    if (userIds.length === 0) return;
    await tx.notification.createMany({
      data: userIds.map((userId) => ({
        tenantId: n.tenantId,
        branchId: n.branchId ?? null,
        userId,
        type: n.type,
        title: n.title,
        body: n.body ?? null,
        data: n.data ?? {},
      })),
    });
  }

  /** Active users of a tenant holding a tenant-wide permission (e.g. owners for approvals). */
  async tenantUsersWith(tx: Tx, tenantId: string, permission: string): Promise<string[]> {
    const users = await tx.user.findMany({
      where: {
        tenantId,
        status: 'active',
        deletedAt: null,
        userRoles: {
          some: {
            branchId: null,
            role: { permissions: { some: { permission: { key: permission } } } },
          },
        },
      },
      select: { id: true },
    });
    return users.map((u) => u.id);
  }

  async list(
    auth: AuthContext,
    q: z.infer<typeof notificationQuerySchema>,
  ): Promise<Paginated<unknown> & { unread: number }> {
    const where: Prisma.NotificationWhereInput = {
      userId: auth.userId,
      tenantId: auth.tenantId,
      ...(q.unreadOnly ? { readAt: null } : {}),
    };
    const [items, total, unread] = await this.run(
      auth,
      async (tx) =>
        [
          await tx.notification.findMany({
            where,
            orderBy: { createdAt: 'desc' },
            skip: (q.page - 1) * q.pageSize,
            take: q.pageSize,
            select: {
              id: true,
              type: true,
              title: true,
              body: true,
              data: true,
              readAt: true,
              createdAt: true,
            },
          }),
          await tx.notification.count({ where }),
          await tx.notification.count({
            where: { userId: auth.userId, tenantId: auth.tenantId, readAt: null },
          }),
        ] as const,
    );
    return { items, page: q.page, pageSize: q.pageSize, total, unread };
  }

  async markRead(auth: AuthContext, id: string): Promise<void> {
    await this.run(auth, async (tx) => {
      const result = await tx.notification.updateMany({
        where: { id, userId: auth.userId, tenantId: auth.tenantId },
        data: { readAt: new Date() },
      });
      if (result.count === 0) throw new NotFoundException('Bildirim bulunamadı.');
    });
  }

  async markAllRead(auth: AuthContext): Promise<{ updated: number }> {
    return this.run(auth, async (tx) => {
      const result = await tx.notification.updateMany({
        where: { userId: auth.userId, tenantId: auth.tenantId, readAt: null },
        data: { readAt: new Date() },
      });
      return { updated: result.count };
    });
  }

  /** Platform admins have no tenant: their own (tenant_id NULL) rows need system context. */
  private run<T>(auth: AuthContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return auth.tenantId ? this.prisma.withTenant(auth.tenantId, fn) : this.prisma.withSystem(fn);
  }
}
