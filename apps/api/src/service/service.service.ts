import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type {
  GuestCallView,
  ServiceBoard,
  ServiceDeliveryView,
  StaffMenu,
  WaiterCallReason,
  WaiterCallView,
} from '@cosmospos/types';
import {
  assertBranchAccess,
  assertCan,
  canAccessBranch,
  tenantOf,
  type AuthContext,
} from '../auth/auth-context.js';
import { settleSession } from '../orders/checks.js';
import { syncOrderStatus } from '../orders/kitchen-flow.js';
import { refreshTableStatus } from '../orders/orders.service.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import { PublicMenuService, type ResolvedQr } from '../tables/public-menu.service.js';

const STATION_NAMES: Record<string, string> = {
  hot: 'Sıcak mutfak',
  cold: 'Soğuk mutfak',
  beverage: 'Bar / içecek',
  dessert: 'Tatlı',
  other: 'Diğer',
};

/** Waiter screen: tables, ready items to pick up and serve, waiter calls. */
@Injectable()
export class ServiceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly menus: PublicMenuService,
  ) {}

  async board(auth: AuthContext, branchId: string): Promise<ServiceBoard> {
    assertBranchAccess(auth, branchId);
    assertCan(auth, 'service.view', branchId);
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const branch = await tx.branch.findFirst({
        where: { id: branchId, tenantId, deletedAt: null },
        select: { currency: true },
      });
      if (!branch) throw new NotFoundException('Şube bulunamadı.');

      const [tables, deliveries, calls] = await Promise.all([
        tx.diningTable.findMany({
          where: { branchId, isActive: true },
          orderBy: { number: 'asc' },
          select: {
            id: true,
            number: true,
            name: true,
            capacity: true,
            status: true,
            area: { select: { id: true, name: true } },
            sessions: {
              where: { status: 'open' },
              select: {
                openedAt: true,
                orders: {
                  where: { status: { notIn: ['cancelled', 'rejected'] } },
                  select: { id: true },
                },
                checks: {
                  where: { status: { in: ['open', 'partially_paid'] } },
                  select: { totalMinor: true },
                },
              },
            },
          },
        }),
        tx.serviceDelivery.findMany({
          where: { branchId, status: { in: ['ready', 'picked_up'] } },
          orderBy: { readyAt: 'asc' },
          take: 200,
          select: {
            id: true,
            status: true,
            readyAt: true,
            pickedUpAt: true,
            pickedUpById: true,
            orderItem: {
              select: {
                productName: true,
                variantName: true,
                quantity: true,
                note: true,
                stationType: true,
                modifiers: { select: { name: true, action: true } },
                order: {
                  select: {
                    id: true,
                    orderNumber: true,
                    table: { select: { id: true, number: true, name: true } },
                  },
                },
              },
            },
          },
        }),
        tx.waiterCall.findMany({
          where: { branchId, status: { in: ['open', 'acknowledged'] } },
          orderBy: { createdAt: 'asc' },
          take: 100,
          select: {
            id: true,
            reason: true,
            note: true,
            status: true,
            createdAt: true,
            acknowledgedAt: true,
            acknowledgedById: true,
            table: { select: { id: true, number: true, name: true } },
          },
        }),
      ]);

      const names = await this.userNames(tx, [
        ...deliveries.map((d) => d.pickedUpById),
        ...calls.map((c) => c.acknowledgedById),
      ]);
      const readyByTable = new Map<string, number>();
      for (const d of deliveries) {
        const t = d.orderItem.order.table?.id;
        if (t) readyByTable.set(t, (readyByTable.get(t) ?? 0) + 1);
      }
      const callsByTable = new Map<string, number>();
      for (const c of calls) callsByTable.set(c.table.id, (callsByTable.get(c.table.id) ?? 0) + 1);

      return {
        serverTime: new Date().toISOString(),
        currency: branch.currency,
        tables: tables.map((t) => {
          const session = t.sessions[0];
          return {
            id: t.id,
            number: t.number,
            name: t.name,
            capacity: t.capacity,
            area: t.area,
            status: t.status,
            openedAt: session?.openedAt.toISOString() ?? null,
            orderCount: session?.orders.length ?? 0,
            totalMinor: session?.checks.reduce((n, c) => n + c.totalMinor, 0) ?? 0,
            readyCount: readyByTable.get(t.id) ?? 0,
            openCalls: callsByTable.get(t.id) ?? 0,
          };
        }),
        deliveries: deliveries.map((d): ServiceDeliveryView => ({
          id: d.id,
          orderId: d.orderItem.order.id,
          orderNumber: d.orderItem.order.orderNumber,
          table: d.orderItem.order.table,
          name: d.orderItem.variantName
            ? `${d.orderItem.productName} (${d.orderItem.variantName})`
            : d.orderItem.productName,
          quantity: d.orderItem.quantity,
          added: d.orderItem.modifiers.filter((m) => m.action === 'add').map((m) => m.name),
          removed: d.orderItem.modifiers.filter((m) => m.action === 'remove').map((m) => m.name),
          note: d.orderItem.note,
          station: STATION_NAMES[d.orderItem.stationType] ?? d.orderItem.stationType,
          status: d.status,
          readyAt: d.readyAt.toISOString(),
          pickedUpAt: d.pickedUpAt?.toISOString() ?? null,
          pickedUpBy: d.pickedUpById ? (names.get(d.pickedUpById) ?? null) : null,
        })),
        calls: calls.map((c): WaiterCallView => ({
          id: c.id,
          table: c.table,
          reason: c.reason,
          note: c.note,
          status: c.status,
          createdAt: c.createdAt.toISOString(),
          acknowledgedAt: c.acknowledgedAt?.toISOString() ?? null,
          acknowledgedBy: c.acknowledgedById ? (names.get(c.acknowledgedById) ?? null) : null,
        })),
      };
    });
  }

  /** Branch menu for taking orders at the table. */
  async menu(auth: AuthContext, branchId: string): Promise<StaffMenu> {
    assertBranchAccess(auth, branchId);
    assertCan(auth, 'order.create', branchId);
    const tenantId = tenantOf(auth);
    const exists = await this.prisma.withTenant(tenantId, (tx) =>
      tx.branch.findFirst({
        where: { id: branchId, tenantId, deletedAt: null },
        select: { id: true },
      }),
    );
    if (!exists) throw new NotFoundException('Şube bulunamadı.');
    return this.menus.staffMenu(tenantId, branchId);
  }

  /**
   * Pick up (ready → picked_up) or serve (ready / picked_up → served) delivery
   * items. All ids must belong to one branch the user can reach; the whole
   * batch fails if any item is already past that step.
   */
  async deliveries(
    auth: AuthContext,
    action: 'pickup' | 'serve',
    ids: string[],
  ): Promise<{ updated: number }> {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const unique = [...new Set(ids)];
      await tx.$queryRaw`SELECT id FROM service_deliveries WHERE id = ANY(${unique}::uuid[]) FOR UPDATE`;
      const rows = await tx.serviceDelivery.findMany({
        where: { id: { in: unique } },
        select: {
          id: true,
          branchId: true,
          status: true,
          orderItemId: true,
          orderItem: {
            select: {
              status: true,
              orderId: true,
              order: { select: { tableId: true, tableSessionId: true } },
            },
          },
        },
      });
      if (rows.length !== unique.length || rows.some((r) => !canAccessBranch(auth, r.branchId))) {
        throw new NotFoundException('Teslim kaydı bulunamadı.');
      }
      for (const branchId of new Set(rows.map((r) => r.branchId))) {
        assertCan(auth, 'service.process', branchId);
      }
      const allowed = action === 'pickup' ? ['ready'] : ['ready', 'picked_up'];
      if (rows.some((r) => !allowed.includes(r.status))) {
        throw new ConflictException(
          action === 'pickup'
            ? 'Seçilen ürünlerden biri zaten teslim alınmış.'
            : 'Seçilen ürünlerden biri zaten servis edilmiş.',
        );
      }

      const now = new Date();
      const to = action === 'pickup' ? 'picked_up' : 'served';
      for (const r of rows) {
        await tx.serviceDelivery.update({
          where: { id: r.id },
          data:
            action === 'pickup'
              ? { status: 'picked_up', pickedUpAt: now, pickedUpById: auth.userId }
              : {
                  status: 'served',
                  servedAt: now,
                  servedById: auth.userId,
                  // Served straight from the pass counts as picked up by the same person.
                  ...(r.status === 'ready' ? { pickedUpAt: now, pickedUpById: auth.userId } : {}),
                },
        });
        await tx.orderItem.update({ where: { id: r.orderItemId }, data: { status: to } });
        await tx.orderStatusHistory.create({
          data: {
            tenantId,
            orderId: r.orderItem.orderId,
            orderItemId: r.orderItemId,
            fromStatus: r.orderItem.status,
            toStatus: to,
            actorType: 'user',
            actorUserId: auth.userId,
          },
        });
      }
      for (const orderId of new Set(rows.map((r) => r.orderItem.orderId))) {
        await syncOrderStatus(tx, tenantId, orderId, auth.userId);
      }
      for (const tableId of new Set(rows.map((r) => r.orderItem.order.tableId).filter(Boolean))) {
        await refreshTableStatus(tx, tableId!);
      }
      // Paid already (pay-first service): serving the last item closes the table.
      for (const sessionId of new Set(
        rows.map((r) => r.orderItem.order.tableSessionId).filter((x): x is string => Boolean(x)),
      )) {
        await settleSession(tx, tenantId, sessionId, auth.userId);
      }
      return { updated: rows.length };
    });
  }

  async callAction(
    auth: AuthContext,
    callId: string,
    action: 'acknowledge' | 'resolve',
  ): Promise<WaiterCallView> {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      await tx.$queryRaw`SELECT id FROM waiter_calls WHERE id = ${callId}::uuid FOR UPDATE`;
      const call = await tx.waiterCall.findFirst({
        where: { id: callId },
        select: { id: true, branchId: true, status: true },
      });
      if (!call || !canAccessBranch(auth, call.branchId))
        throw new NotFoundException('Çağrı bulunamadı.');
      assertCan(auth, 'service.process', call.branchId);
      if (action === 'acknowledge' && call.status !== 'open') {
        throw new ConflictException('Bu çağrıyla zaten ilgileniliyor.');
      }
      if (action === 'resolve' && !['open', 'acknowledged'].includes(call.status)) {
        throw new ConflictException('Bu çağrı zaten kapatılmış.');
      }
      const now = new Date();
      const c = await tx.waiterCall.update({
        where: { id: callId },
        data:
          action === 'acknowledge'
            ? { status: 'acknowledged', acknowledgedAt: now, acknowledgedById: auth.userId }
            : {
                status: 'resolved',
                resolvedAt: now,
                ...(call.status === 'open'
                  ? { acknowledgedAt: now, acknowledgedById: auth.userId }
                  : {}),
              },
        select: {
          id: true,
          reason: true,
          note: true,
          status: true,
          createdAt: true,
          acknowledgedAt: true,
          acknowledgedById: true,
          table: { select: { id: true, number: true, name: true } },
        },
      });
      const names = await this.userNames(tx, [c.acknowledgedById]);
      return {
        id: c.id,
        table: c.table,
        reason: c.reason,
        note: c.note,
        status: c.status,
        createdAt: c.createdAt.toISOString(),
        acknowledgedAt: c.acknowledgedAt?.toISOString() ?? null,
        acknowledgedBy: c.acknowledgedById ? (names.get(c.acknowledgedById) ?? null) : null,
      };
    });
  }

  // --- guest side ------------------------------------------------------------------------

  /**
   * Guest calls a waiter or asks for the bill. One open call per table and
   * reason: repeated taps return the existing call instead of piling up.
   */
  async guestCall(
    qr: ResolvedQr,
    reason: WaiterCallReason,
    note: string | null | undefined,
  ): Promise<GuestCallView> {
    return this.prisma.withTenant(qr.tenantId, async (tx) => {
      await tx.$queryRaw`SELECT id FROM tables WHERE id = ${qr.tableId}::uuid FOR UPDATE`;
      const existing = await tx.waiterCall.findFirst({
        where: { tableId: qr.tableId, reason, status: { in: ['open', 'acknowledged'] } },
        select: { id: true, reason: true, status: true, createdAt: true },
      });
      const call =
        existing ??
        (await tx.waiterCall.create({
          data: {
            tenantId: qr.tenantId,
            branchId: qr.branchId,
            tableId: qr.tableId,
            tableSessionId:
              (
                await tx.tableSession.findFirst({
                  where: { tableId: qr.tableId, status: 'open' },
                  select: { id: true },
                })
              )?.id ?? null,
            reason,
            note: note?.trim() || null,
          },
          select: { id: true, reason: true, status: true, createdAt: true },
        }));
      return { ...call, createdAt: call.createdAt.toISOString() };
    });
  }

  /** Open calls of the table, so the guest screen shows "on the way". */
  async guestCalls(qr: ResolvedQr): Promise<GuestCallView[]> {
    return this.prisma.withTenant(qr.tenantId, async (tx) => {
      const since = new Date(Date.now() - 2 * 60 * 60_000);
      const rows = await tx.waiterCall.findMany({
        where: {
          tableId: qr.tableId,
          createdAt: { gte: since },
          status: { in: ['open', 'acknowledged'] },
        },
        orderBy: { createdAt: 'desc' },
        select: { id: true, reason: true, status: true, createdAt: true },
      });
      return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
    });
  }

  private async userNames(tx: Tx, ids: (string | null)[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter((x): x is string => Boolean(x)))];
    if (unique.length === 0) return new Map();
    const users = await tx.user.findMany({
      where: { id: { in: unique } },
      select: { id: true, fullName: true },
    });
    return new Map(users.map((u) => [u.id, u.fullName]));
  }
}
