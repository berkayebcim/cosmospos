import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { z } from 'zod';
import { canTransitionOrder } from '@cosmospos/shared';
import type {
  GuestOrderView,
  OrderDetail,
  OrderStatus,
  OrderSummary,
  Paginated,
  TableStatus,
} from '@cosmospos/types';
import type {
  guestOrderSchema,
  orderActionSchema,
  orderListQuerySchema,
  orderLineSchema,
  staffOrderSchema,
} from '@cosmospos/validation';
import { AuditService } from '../audit/audit.service.js';
import {
  assertBranchAccess,
  assertCan,
  branchWhere,
  can,
  canAccessBranch,
  tenantOf,
  type AuthContext,
} from '../auth/auth-context.js';
import type { RequestMeta } from '../common/request-meta.js';
import { Prisma, type OrderSource } from '../generated/prisma/client.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import type { ResolvedQr } from '../tables/public-menu.service.js';
import { onOrderAccepted, onOrderCancelled } from '../inventory/stock-flow.js';
import { recalcCheck, settleSession } from './checks.js';
import { routeToKitchen } from './kitchen-flow.js';
import { buildOrderItems, nextBranchNumber } from './order-builder.js';

type Actor =
  { type: 'customer'; guestKey: string } | { type: 'user'; userId: string } | { type: 'system' };

interface PlaceInput {
  tenantId: string;
  branchId: string;
  tableId: string | null;
  source: OrderSource;
  idempotencyKey: string;
  note: string | null;
  items: z.infer<typeof orderLineSchema>[];
  actor: Actor;
  /** QR orders wait for kitchen acceptance when the branch requires it. */
  needsAcceptance: boolean;
  /** Online delivery platform order. */
  channel?: {
    channelId: string;
    externalOrderId: string;
    externalTotalMinor: number | null;
    deliveryInfo: Prisma.InputJsonValue | null;
  };
}

export type ChannelPlaceInput = Omit<PlaceInput, 'tableId'> & {
  channel: NonNullable<PlaceInput['channel']>;
};

const ACTIVE: OrderStatus[] = [
  'placed',
  'pending_acceptance',
  'accepted',
  'preparing',
  'partially_ready',
  'ready',
  'picked_up',
  'served',
];
const LIST_FILTER: Record<z.infer<typeof orderListQuerySchema>['status'], OrderStatus[] | null> = {
  active: ACTIVE,
  pending_acceptance: ['pending_acceptance'],
  ready: ['ready', 'picked_up'],
  closed: ['completed', 'cancelled', 'rejected'],
  all: null,
};

const SUMMARY_SELECT = {
  id: true,
  branchId: true,
  orderNumber: true,
  source: true,
  status: true,
  paymentStatus: true,
  totalMinor: true,
  currency: true,
  customerNote: true,
  createdByUserId: true,
  placedAt: true,
  createdAt: true,
  table: { select: { id: true, number: true, name: true } },
  _count: { select: { items: true } },
} satisfies Prisma.OrderSelect;
type SummaryRow = Prisma.OrderGetPayload<{ select: typeof SUMMARY_SELECT }>;

/**
 * Order lifecycle from placement to cancellation. Each status change is
 * validated against the shared state machine and written to the append-only
 * order_status_history; table status is derived from the open orders.
 */
@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // --- placement -----------------------------------------------------------------------

  async placeGuestOrder(
    qr: ResolvedQr,
    input: z.infer<typeof guestOrderSchema>,
  ): Promise<GuestOrderView> {
    const id = await this.prisma.withTenant(qr.tenantId, async (tx) => {
      const branch = await tx.branch.findUniqueOrThrow({
        where: { id: qr.branchId },
        select: { requireKitchenAcceptance: true },
      });
      return this.place(tx, {
        tenantId: qr.tenantId,
        branchId: qr.branchId,
        tableId: qr.tableId,
        source: 'qr',
        idempotencyKey: input.idempotencyKey,
        note: input.note,
        items: input.items,
        actor: { type: 'customer', guestKey: input.guestKey },
        needsAcceptance: branch.requireKitchenAcceptance,
      });
    });
    const views = await this.guestOrders(qr, input.guestKey);
    return views.find((o) => o.id === id)!;
  }

  async placeStaffOrder(
    auth: AuthContext,
    branchId: string,
    input: z.infer<typeof staffOrderSchema>,
  ): Promise<OrderDetail> {
    assertCan(auth, 'order.create', branchId);
    const tenantId = tenantOf(auth);
    const id = await this.prisma.withTenant(tenantId, async (tx) => {
      const branch = await tx.branch.findFirst({
        where: { id: branchId, tenantId, deletedAt: null, isActive: true },
        select: { id: true },
      });
      if (!branch) throw new NotFoundException('Şube bulunamadı.');
      if (input.tableId) {
        const table = await tx.diningTable.findFirst({
          where: { id: input.tableId, branchId, isActive: true },
          select: { id: true },
        });
        if (!table) {
          const message = 'Masa bulunamadı.';
          throw new NotFoundException({ message, details: [{ path: 'tableId', message }] });
        }
      }
      return this.place(tx, {
        tenantId,
        branchId,
        tableId: input.tableId,
        source: input.source,
        idempotencyKey: input.idempotencyKey,
        note: input.note,
        items: input.items,
        actor: { type: 'user', userId: auth.userId },
        // Staff take the order themselves: no separate acceptance step.
        needsAcceptance: false,
      });
    });
    return this.detail(auth, id);
  }

  // --- delivery platforms (called by DeliveryService inside its transaction) -----------

  placeForChannel(tx: Tx, input: ChannelPlaceInput): Promise<string> {
    return this.place(tx, { ...input, tableId: null });
  }

  async acceptInTx(tx: Tx, tenantId: string, orderId: string, userId: string | null) {
    const order = await tx.order.findUniqueOrThrow({
      where: { id: orderId },
      select: { status: true },
    });
    this.assertTransition(order.status, 'accepted');
    await this.applyAccept(tx, tenantId, orderId, userId ? 'user' : 'system', userId, null);
  }

  async stopInTx(
    tx: Tx,
    tenantId: string,
    orderId: string,
    to: 'rejected' | 'cancelled',
    userId: string | null,
    reason: string,
  ) {
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
    const order = await tx.order.findUniqueOrThrow({
      where: { id: orderId },
      select: { id: true, status: true, checkId: true, branchId: true },
    });
    this.assertTransition(order.status, to);
    await this.applyStop(tx, tenantId, order, to, userId, reason);
    await onOrderCancelled(tx, tenantId, order.branchId, order.id, userId);
  }

  /** Returns the order id. Idempotent per (tenant, idempotencyKey). */
  private async place(tx: Tx, input: PlaceInput): Promise<string> {
    // Orders of one table queue up: two phones ordering at once must share one
    // session and check. An advisory lock, so it cannot deadlock with the till.
    const queue = input.tableId ?? input.idempotencyKey;
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${queue}, 0))`;
    const existing = await tx.order.findFirst({
      where: { tenantId: input.tenantId, idempotencyKey: input.idempotencyKey },
      select: { id: true, branchId: true, tableId: true },
    });
    if (existing) {
      if (existing.branchId !== input.branchId || existing.tableId !== input.tableId) {
        throw new ConflictException('Bu istek anahtarı başka bir sipariş için kullanılmış.');
      }
      return existing.id;
    }

    const built = await buildOrderItems(tx, input.tenantId, input.branchId, input.items, {
      campaigns: !input.channel,
    });
    const session = input.tableId ? await this.openSession(tx, input, input.tableId) : null;
    const check = await this.openCheck(tx, input, session?.id ?? null);
    const orderNumber = await nextBranchNumber(tx, input.branchId, 'order');
    const actorUserId = input.actor.type === 'user' ? input.actor.userId : null;
    const actorType = input.actor.type;
    const now = new Date();

    const order = await tx.order.create({
      data: {
        tenantId: input.tenantId,
        branchId: input.branchId,
        tableId: input.tableId,
        tableSessionId: session?.id ?? null,
        checkId: check.id,
        customerId: check.customerId,
        orderNumber,
        source: input.source,
        status: 'placed',
        customerNote: input.note,
        guestKey: input.actor.type === 'customer' ? input.actor.guestKey : null,
        subtotalMinor: built.subtotalMinor,
        taxMinor: built.taxMinor,
        totalMinor: built.totalMinor,
        currency: check.currency,
        idempotencyKey: input.idempotencyKey,
        createdByUserId: actorUserId,
        placedAt: now,
        ...(input.channel
          ? {
              channelId: input.channel.channelId,
              externalOrderId: input.channel.externalOrderId,
              externalTotalMinor: input.channel.externalTotalMinor,
              deliveryInfo: input.channel.deliveryInfo ?? Prisma.JsonNull,
            }
          : {}),
      },
      select: { id: true },
    });

    for (const item of built.items) {
      const row = await tx.orderItem.create({
        data: { ...item.data, tenantId: input.tenantId, orderId: order.id },
        select: { id: true, quantity: true, lineTotalMinor: true, lineTaxMinor: true },
      });
      if (item.modifiers.length) {
        await tx.orderItemModifier.createMany({
          data: item.modifiers.map((m) => ({ ...m, orderItemId: row.id })),
        });
      }
      await tx.checkItem.create({
        data: {
          checkId: check.id,
          orderItemId: row.id,
          quantity: row.quantity,
          amountMinor: row.lineTotalMinor,
          taxMinor: row.lineTaxMinor,
        },
      });
    }
    await recalcCheck(tx, check.id);

    await this.history(tx, input.tenantId, order.id, null, 'placed', actorType, actorUserId);
    await this.history(
      tx,
      input.tenantId,
      order.id,
      'placed',
      'pending_acceptance',
      'system',
      null,
    );
    await tx.order.update({ where: { id: order.id }, data: { status: 'pending_acceptance' } });
    if (!input.needsAcceptance) {
      await this.applyAccept(tx, input.tenantId, order.id, 'system', null, 'Otomatik kabul');
    }
    if (input.tableId) await refreshTableStatus(tx, input.tableId);
    return order.id;
  }

  private async openSession(tx: Tx, input: PlaceInput, tableId: string) {
    const find = () =>
      tx.tableSession.findFirst({ where: { tableId, status: 'open' }, select: { id: true } });
    const found = await find();
    if (found) return found;
    try {
      // Savepoint: a concurrent first order on the same table may win the unique index.
      return await tx.tableSession.create({
        data: {
          tenantId: input.tenantId,
          branchId: input.branchId,
          tableId,
          openedById: input.actor.type === 'user' ? input.actor.userId : null,
        },
        select: { id: true },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException(
          'Masada aynı anda başka bir sipariş açıldı; lütfen tekrar deneyin.',
        );
      }
      throw err;
    }
  }

  /** One open check per table session; orders without a table get their own check. */
  private async openCheck(tx: Tx, input: PlaceInput, sessionId: string | null) {
    if (sessionId) {
      const open = await tx.check.findFirst({
        where: {
          tableSessionId: sessionId,
          parentCheckId: null,
          status: { in: ['open', 'partially_paid'] },
        },
        select: { id: true, currency: true, customerId: true },
        orderBy: { openedAt: 'asc' },
      });
      if (open) {
        // The till may be closing this check right now: wait, then look again.
        const [row] = await tx.$queryRaw<{ status: string }[]>`
          SELECT status::text AS status FROM checks WHERE id = ${open.id}::uuid FOR UPDATE`;
        if (row && (row.status === 'open' || row.status === 'partially_paid')) return open;
      }
    }
    const branch = await tx.branch.findUniqueOrThrow({
      where: { id: input.branchId },
      select: { currency: true },
    });
    return tx.check.create({
      data: {
        tenantId: input.tenantId,
        branchId: input.branchId,
        tableSessionId: sessionId,
        checkNumber: await nextBranchNumber(tx, input.branchId, 'check'),
        currency: branch.currency,
        openedById: input.actor.type === 'user' ? input.actor.userId : null,
      },
      select: { id: true, currency: true, customerId: true },
    });
  }

  // --- transitions ---------------------------------------------------------------------

  async act(
    auth: AuthContext,
    orderId: string,
    input: z.infer<typeof orderActionSchema>,
    meta: RequestMeta,
  ): Promise<{ id: string; status: OrderStatus }> {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const order = await this.lockOrder(tx, auth, orderId);
      const perm = input.action === 'cancel' ? 'order.cancel' : 'kitchen.process';
      if (
        !can(auth, perm, order.branchId) &&
        !(input.action !== 'cancel' && can(auth, 'order.update', order.branchId))
      ) {
        throw new ForbiddenException('Bu işlem için yetkiniz yok.');
      }
      if (input.action === 'accept') {
        this.assertTransition(order.status, 'accepted');
        await this.applyAccept(tx, tenantId, order.id, 'user', auth.userId, null);
      } else {
        const to = input.action === 'reject' ? 'rejected' : 'cancelled';
        this.assertTransition(order.status, to);
        await this.applyStop(tx, tenantId, order, to, auth.userId, input.reason);
        await onOrderCancelled(tx, tenantId, order.branchId, order.id, auth.userId);
        await this.audit.record(tx, {
          tenantId,
          branchId: order.branchId,
          actorUserId: auth.userId,
          action: `order.${to}`,
          entityType: 'order',
          entityId: order.id,
          before: { status: order.status, totalMinor: order.totalMinor },
          after: { status: to, reason: input.reason },
          meta,
        });
      }
      if (order.tableId) await refreshTableStatus(tx, order.tableId);
      // Nothing left on the table (e.g. its only order rejected): free it.
      if (order.tableSessionId && input.action !== 'accept') {
        await settleSession(tx, tenantId, order.tableSessionId, auth.userId);
      }
      const after = await tx.order.findUniqueOrThrow({
        where: { id: order.id },
        select: { id: true, status: true },
      });
      return after;
    });
  }

  private assertTransition(from: OrderStatus, to: OrderStatus) {
    if (!canTransitionOrder(from, to)) {
      throw new ConflictException(`Sipariş bu durumdayken bu işlem yapılamaz (${from} → ${to}).`);
    }
  }

  private async applyAccept(
    tx: Tx,
    tenantId: string,
    orderId: string,
    actorType: 'user' | 'system',
    userId: string | null,
    reason: string | null,
  ) {
    const order = await tx.order.update({
      where: { id: orderId },
      data: { status: 'accepted', acceptedAt: new Date() },
      select: { branchId: true },
    });
    await tx.orderItem.updateMany({
      where: { orderId, status: 'pending' },
      data: { status: 'accepted' },
    });
    await routeToKitchen(tx, tenantId, order.branchId, orderId);
    await onOrderAccepted(tx, tenantId, order.branchId, orderId, userId);
    await this.history(
      tx,
      tenantId,
      orderId,
      'pending_acceptance',
      'accepted',
      actorType,
      userId,
      reason,
    );
  }

  /** Reject or cancel: items stop, their check lines are voided, totals recomputed. */
  private async applyStop(
    tx: Tx,
    tenantId: string,
    order: { id: string; status: OrderStatus; checkId: string | null },
    to: 'rejected' | 'cancelled',
    userId: string | null,
    reason: string,
  ) {
    await tx.order.update({
      where: { id: order.id },
      data: { status: to, cancelledAt: new Date(), cancelReason: reason },
    });
    await tx.orderItem.updateMany({
      where: { orderId: order.id, status: { notIn: ['served', 'cancelled', 'rejected'] } },
      data: { status: to === 'rejected' ? 'rejected' : 'cancelled' },
    });
    // Kitchen stops too: open tickets and their unfinished items are cancelled.
    await tx.kitchenTicketItem.updateMany({
      where: { ticket: { orderId: order.id }, status: { in: ['pending', 'preparing'] } },
      data: { status: 'cancelled' },
    });
    await tx.kitchenTicket.updateMany({
      where: { orderId: order.id, status: { notIn: ['ready', 'rejected', 'cancelled'] } },
      data: { status: 'cancelled' },
    });
    if (order.checkId) {
      await tx.checkItem.updateMany({
        where: { checkId: order.checkId, orderItem: { orderId: order.id } },
        data: { isVoided: true },
      });
      await recalcCheck(tx, order.checkId);
    }
    await this.history(
      tx,
      tenantId,
      order.id,
      order.status,
      to,
      userId ? 'user' : 'system',
      userId,
      reason,
    );
  }

  /** Row lock so two screens cannot move the same order at once. */
  private async lockOrder(tx: Tx, auth: AuthContext, orderId: string) {
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
    const order = await tx.order.findFirst({
      where: { id: orderId },
      select: {
        id: true,
        branchId: true,
        tableId: true,
        tableSessionId: true,
        status: true,
        checkId: true,
        totalMinor: true,
      },
    });
    if (!order || !canAccessBranch(auth, order.branchId))
      throw new NotFoundException('Sipariş bulunamadı.');
    return order;
  }

  private history(
    tx: Tx,
    tenantId: string,
    orderId: string,
    from: string | null,
    to: string,
    actorType: 'user' | 'customer' | 'system',
    actorUserId: string | null,
    reason: string | null = null,
  ) {
    return tx.orderStatusHistory.create({
      data: { tenantId, orderId, fromStatus: from, toStatus: to, actorType, actorUserId, reason },
    });
  }

  // --- reads ---------------------------------------------------------------------------

  async list(
    auth: AuthContext,
    branchId: string,
    q: z.infer<typeof orderListQuerySchema>,
  ): Promise<Paginated<OrderSummary> & { counts: Record<string, number> }> {
    assertBranchAccess(auth, branchId);
    assertCan(auth, 'order.view', branchId);
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const branch = await tx.branch.findFirst({
        where: { id: branchId, tenantId },
        select: { id: true },
      });
      if (!branch) throw new NotFoundException('Şube bulunamadı.');
      const statuses = LIST_FILTER[q.status];
      const where: Prisma.OrderWhereInput = {
        branchId,
        ...(statuses ? { status: { in: statuses } } : {}),
        ...(q.tableId ? { tableId: q.tableId } : {}),
      };
      const [rows, total, grouped] = await Promise.all([
        tx.order.findMany({
          where,
          orderBy: { createdAt: q.status === 'closed' || q.status === 'all' ? 'desc' : 'asc' },
          skip: (q.page - 1) * q.pageSize,
          take: q.pageSize,
          select: SUMMARY_SELECT,
        }),
        tx.order.count({ where }),
        tx.order.groupBy({
          by: ['status'],
          where: { branchId, status: { in: ACTIVE } },
          _count: true,
        }),
      ]);
      const names = await this.userNames(
        tx,
        rows.map((r) => r.createdByUserId),
      );
      const count = (s: OrderStatus[]) =>
        grouped.filter((g) => s.includes(g.status)).reduce((n, g) => n + g._count, 0);
      return {
        items: rows.map((r) => this.summary(r, names)),
        page: q.page,
        pageSize: q.pageSize,
        total,
        counts: {
          active: count(ACTIVE),
          pending_acceptance: count(['pending_acceptance']),
          ready: count(['ready', 'picked_up']),
        },
      };
    });
  }

  async detail(auth: AuthContext, orderId: string): Promise<OrderDetail> {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const o = await tx.order.findFirst({
        where: { id: orderId, ...branchWhere(auth, 'order.view') },
        select: {
          ...SUMMARY_SELECT,
          subtotalMinor: true,
          taxMinor: true,
          discountMinor: true,
          checkId: true,
          cancelReason: true,
          items: {
            orderBy: { createdAt: 'asc' },
            select: {
              id: true,
              productId: true,
              productName: true,
              variantName: true,
              stationType: true,
              quantity: true,
              unitPriceMinor: true,
              modifiersTotalMinor: true,
              lineTotalMinor: true,
              lineTaxMinor: true,
              taxRateBps: true,
              note: true,
              allergenCodes: true,
              status: true,
              modifiers: {
                select: { name: true, groupName: true, action: true, priceDeltaMinor: true },
              },
            },
          },
          statusHistory: {
            where: { orderItemId: null },
            orderBy: { createdAt: 'asc' },
            select: {
              id: true,
              fromStatus: true,
              toStatus: true,
              actorType: true,
              actorUserId: true,
              reason: true,
              createdAt: true,
            },
          },
        },
      });
      if (!o) throw new NotFoundException('Sipariş bulunamadı.');
      const names = await this.userNames(tx, [
        o.createdByUserId,
        ...o.statusHistory.map((h) => h.actorUserId),
      ]);
      return {
        ...this.summary(o, names),
        subtotalMinor: o.subtotalMinor,
        taxMinor: o.taxMinor,
        discountMinor: o.discountMinor,
        checkId: o.checkId,
        cancelReason: o.cancelReason,
        items: o.items,
        history: o.statusHistory.map((h) => ({
          id: h.id,
          fromStatus: h.fromStatus,
          toStatus: h.toStatus,
          actorType: h.actorType,
          actorName: h.actorUserId ? (names.get(h.actorUserId) ?? null) : null,
          reason: h.reason,
          createdAt: h.createdAt.toISOString(),
        })),
      };
    });
  }

  /** The guest's own orders in the table's current session (device-scoped, no PII). */
  async guestOrders(qr: ResolvedQr, guestKey: string): Promise<GuestOrderView[]> {
    return this.prisma.withTenant(qr.tenantId, async (tx) => {
      const session = await tx.tableSession.findFirst({
        where: { tableId: qr.tableId, status: 'open' },
        select: { id: true },
      });
      if (!session) return [];
      const orders = await tx.order.findMany({
        where: { tableSessionId: session.id, guestKey },
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: {
          id: true,
          orderNumber: true,
          status: true,
          totalMinor: true,
          currency: true,
          createdAt: true,
          items: {
            orderBy: { createdAt: 'asc' },
            select: {
              productName: true,
              variantName: true,
              quantity: true,
              status: true,
              lineTotalMinor: true,
            },
          },
        },
      });
      return orders.map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        status: o.status,
        totalMinor: o.totalMinor,
        currency: o.currency,
        createdAt: o.createdAt.toISOString(),
        items: o.items.map((i) => ({
          name: i.variantName ? `${i.productName} (${i.variantName})` : i.productName,
          quantity: i.quantity,
          status: i.status,
          lineTotalMinor: i.lineTotalMinor,
        })),
      }));
    });
  }

  private summary(r: SummaryRow, names: Map<string, string>): OrderSummary {
    return {
      id: r.id,
      branchId: r.branchId,
      orderNumber: r.orderNumber,
      source: r.source,
      status: r.status,
      paymentStatus: r.paymentStatus,
      table: r.table,
      itemCount: r._count.items,
      totalMinor: r.totalMinor,
      currency: r.currency,
      customerNote: r.customerNote,
      createdByName: r.createdByUserId ? (names.get(r.createdByUserId) ?? null) : null,
      placedAt: r.placedAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
    };
  }

  private async userNames(tx: Tx, ids: (string | null)[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter((x): x is string => !!x))];
    if (!unique.length) return new Map();
    const users = await tx.user.findMany({
      where: { id: { in: unique } },
      select: { id: true, fullName: true },
    });
    return new Map(users.map((u) => [u.id, u.fullName]));
  }
}

/**
 * Table status derived from the open session's orders (never set by hand):
 * no session → available; session without live orders → awaiting_order (or
 * open_check once something was served); any order waiting/cooking →
 * preparing; anything ready → awaiting_service.
 */
export async function refreshTableStatus(tx: Tx, tableId: string): Promise<TableStatus> {
  const session = await tx.tableSession.findFirst({
    where: { tableId, status: 'open' },
    select: { id: true },
  });
  let status: TableStatus = 'available';
  if (session) {
    const orders = await tx.order.findMany({
      where: { tableSessionId: session.id },
      select: { status: true },
    });
    const has = (...s: OrderStatus[]) => orders.some((o) => s.includes(o.status));
    status = has('ready', 'picked_up')
      ? 'awaiting_service'
      : has('placed', 'pending_acceptance', 'accepted', 'preparing', 'partially_ready')
        ? 'preparing'
        : has('served', 'completed')
          ? 'open_check'
          : 'awaiting_order';
  }
  await tx.diningTable.update({ where: { id: tableId }, data: { status } });
  return status;
}
