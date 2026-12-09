import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { z } from 'zod';
import type {
  KitchenBoard,
  KitchenItemView,
  KitchenStationView,
  KitchenTicketView,
} from '@cosmospos/types';
import type { kitchenStationSchema } from '@cosmospos/validation';
import { onItemsReady } from '../inventory/stock-flow.js';
import { AuditService } from '../audit/audit.service.js';
import {
  assertBranchAccess,
  assertCan,
  can,
  canAccessBranch,
  tenantOf,
  type AuthContext,
} from '../auth/auth-context.js';
import type { RequestMeta } from '../common/request-meta.js';
import { Prisma } from '../generated/prisma/client.js';
import { ensureStations, syncOrderStatus, syncTicketStatus } from '../orders/kitchen-flow.js';
import { refreshTableStatus } from '../orders/orders.service.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';

const STATION_SELECT = {
  id: true,
  name: true,
  type: true,
  warnAfterMinutes: true,
  soundEnabled: true,
  isActive: true,
  sortOrder: true,
} satisfies Prisma.KitchenStationSelect;

const ITEM_SELECT = {
  id: true,
  orderItemId: true,
  status: true,
  orderItem: {
    select: {
      productName: true,
      variantName: true,
      quantity: true,
      note: true,
      allergenCodes: true,
      modifiers: { select: { name: true, action: true } },
    },
  },
} satisfies Prisma.KitchenTicketItemSelect;

const TICKET_SELECT = {
  id: true,
  orderId: true,
  status: true,
  acceptedAt: true,
  startedAt: true,
  readyAt: true,
  station: { select: { id: true, name: true, type: true, warnAfterMinutes: true } },
  order: {
    select: {
      orderNumber: true,
      source: true,
      customerNote: true,
      placedAt: true,
      createdAt: true,
      table: { select: { number: true, name: true } },
    },
  },
  items: { select: ITEM_SELECT, orderBy: { orderItem: { createdAt: 'asc' } } },
} satisfies Prisma.KitchenTicketSelect;
type TicketRow = Prisma.KitchenTicketGetPayload<{ select: typeof TICKET_SELECT }>;

type Names = Map<string, string>;

function itemView(
  i: Prisma.KitchenTicketItemGetPayload<{ select: typeof ITEM_SELECT }>,
  names: Names,
): KitchenItemView {
  return {
    id: i.id,
    orderItemId: i.orderItemId,
    name: i.orderItem.productName,
    variantName: i.orderItem.variantName,
    quantity: i.orderItem.quantity,
    added: i.orderItem.modifiers.filter((m) => m.action === 'add').map((m) => m.name),
    removed: i.orderItem.modifiers.filter((m) => m.action === 'remove').map((m) => m.name),
    note: i.orderItem.note,
    allergenCodes: i.orderItem.allergenCodes,
    allergenNames: i.orderItem.allergenCodes.map((c) => names.get(c) ?? c),
    status: i.status,
  };
}

function ticketView(t: TicketRow, names: Names): KitchenTicketView {
  return {
    id: t.id,
    orderId: t.orderId,
    orderNumber: t.order.orderNumber,
    source: t.order.source,
    table: t.order.table,
    customerNote: t.order.customerNote,
    station: t.station,
    status: t.status,
    placedAt: (t.order.placedAt ?? t.order.createdAt).toISOString(),
    acceptedAt: t.acceptedAt?.toISOString() ?? null,
    startedAt: t.startedAt?.toISOString() ?? null,
    readyAt: t.readyAt?.toISOString() ?? null,
    items: t.items.map((i) => itemView(i, names)),
  };
}

/** Kitchen display: station tickets, start / ready, station settings. */
@Injectable()
export class KitchenService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async board(auth: AuthContext, branchId: string, stationId?: string): Promise<KitchenBoard> {
    assertBranchAccess(auth, branchId);
    assertCan(auth, 'kitchen.view', branchId);
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      await this.branch(tx, tenantId, branchId);
      await ensureStations(tx, tenantId, branchId);
      const stationFilter = stationId ? { stationId } : {};
      const since = new Date(Date.now() - 30 * 60_000);
      const names = await this.allergenNames(tx);
      const [stations, tickets, recent, pending] = await Promise.all([
        tx.kitchenStation.findMany({
          where: { branchId },
          orderBy: { sortOrder: 'asc' },
          select: STATION_SELECT,
        }),
        tx.kitchenTicket.findMany({
          where: {
            branchId,
            ...stationFilter,
            status: { in: ['accepted', 'preparing', 'partially_ready'] },
          },
          orderBy: { createdAt: 'asc' },
          take: 200,
          select: TICKET_SELECT,
        }),
        tx.kitchenTicket.findMany({
          where: { branchId, ...stationFilter, status: 'ready', readyAt: { gte: since } },
          orderBy: { readyAt: 'desc' },
          take: 20,
          select: TICKET_SELECT,
        }),
        can(auth, 'kitchen.process', branchId)
          ? tx.order.findMany({
              where: { branchId, status: 'pending_acceptance' },
              orderBy: { createdAt: 'asc' },
              take: 50,
              select: {
                id: true,
                orderNumber: true,
                customerNote: true,
                placedAt: true,
                createdAt: true,
                table: { select: { number: true, name: true } },
                items: {
                  orderBy: { createdAt: 'asc' },
                  select: {
                    productName: true,
                    variantName: true,
                    quantity: true,
                    note: true,
                    modifiers: { select: { name: true, action: true } },
                  },
                },
              },
            })
          : Promise.resolve([]),
      ]);
      return {
        serverTime: new Date().toISOString(),
        stations: stations satisfies KitchenStationView[],
        pending: pending.map((o) => ({
          orderId: o.id,
          orderNumber: o.orderNumber,
          table: o.table,
          customerNote: o.customerNote,
          placedAt: (o.placedAt ?? o.createdAt).toISOString(),
          items: o.items.map((i) => ({
            name: i.variantName ? `${i.productName} (${i.variantName})` : i.productName,
            quantity: i.quantity,
            added: i.modifiers.filter((m) => m.action === 'add').map((m) => m.name),
            removed: i.modifiers.filter((m) => m.action === 'remove').map((m) => m.name),
            note: i.note,
          })),
        })),
        tickets: tickets.map((t) => ticketView(t, names)),
        recent: recent.map((t) => ticketView(t, names)),
      };
    });
  }

  /** Cook starts the ticket: all waiting items move to "preparing". */
  async start(auth: AuthContext, ticketId: string): Promise<KitchenTicketView> {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const ticket = await this.lockTicket(tx, auth, ticketId);
      if (ticket.status !== 'accepted') {
        throw new ConflictException('Bu fiş zaten hazırlanıyor veya tamamlandı.');
      }
      const now = new Date();
      const items = await tx.kitchenTicketItem.findMany({
        where: { ticketId, status: 'pending' },
        select: { id: true, orderItemId: true },
      });
      await tx.kitchenTicketItem.updateMany({
        where: { id: { in: items.map((i) => i.id) } },
        data: { status: 'preparing', startedAt: now },
      });
      await tx.orderItem.updateMany({
        where: { id: { in: items.map((i) => i.orderItemId) }, status: 'accepted' },
        data: { status: 'preparing' },
      });
      await tx.kitchenTicket.update({
        where: { id: ticketId },
        data: { status: 'preparing', startedAt: now },
      });
      await syncOrderStatus(tx, tenantId, ticket.orderId, auth.userId);
      return this.ticket(tx, ticketId);
    });
  }

  /**
   * Marks items ready (all remaining when `itemIds` is empty). Each ready item
   * gets a service delivery record for the waiter (picked up → served).
   */
  async ready(
    auth: AuthContext,
    ticketId: string,
    itemIds: string[] | undefined,
  ): Promise<KitchenTicketView> {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const ticket = await this.lockTicket(tx, auth, ticketId);
      if (!['accepted', 'preparing', 'partially_ready'].includes(ticket.status)) {
        throw new ConflictException('Bu fiş artık güncellenemez.');
      }
      const open = await tx.kitchenTicketItem.findMany({
        where: { ticketId, status: { in: ['pending', 'preparing'] } },
        select: { id: true, orderItemId: true },
      });
      const chosen = itemIds?.length ? open.filter((i) => itemIds.includes(i.id)) : open;
      if (itemIds?.length && chosen.length !== itemIds.length) {
        throw new ConflictException('Seçilen ürünlerden biri zaten hazır veya iptal edilmiş.');
      }
      if (chosen.length === 0) throw new ConflictException('Hazırlanacak ürün kalmadı.');
      const now = new Date();
      await tx.kitchenTicketItem.updateMany({
        where: { id: { in: chosen.map((i) => i.id) } },
        data: { status: 'ready', readyAt: now, readyById: auth.userId },
      });
      for (const item of chosen) {
        const before = await tx.orderItem.update({
          where: { id: item.orderItemId },
          data: { status: 'ready' },
          select: { status: true },
        });
        await tx.orderStatusHistory.create({
          data: {
            tenantId,
            orderId: ticket.orderId,
            orderItemId: item.orderItemId,
            fromStatus: 'preparing',
            toStatus: before.status,
            actorType: 'user',
            actorUserId: auth.userId,
          },
        });
        await tx.serviceDelivery.create({
          data: {
            tenantId,
            branchId: ticket.branchId,
            orderItemId: item.orderItemId,
            readyAt: now,
          },
        });
      }
      if (!ticket.startedAt) {
        await tx.kitchenTicket.update({ where: { id: ticketId }, data: { startedAt: now } });
      }
      await syncTicketStatus(tx, ticketId);
      await onItemsReady(
        tx,
        tenantId,
        ticket.branchId,
        chosen.map((c) => c.orderItemId),
        auth.userId,
      );
      await syncOrderStatus(tx, tenantId, ticket.orderId, auth.userId);
      if (ticket.order.tableId) await refreshTableStatus(tx, ticket.order.tableId);
      return this.ticket(tx, ticketId);
    });
  }

  // --- stations ------------------------------------------------------------------------

  async stations(auth: AuthContext, branchId: string): Promise<KitchenStationView[]> {
    assertBranchAccess(auth, branchId);
    assertCan(auth, 'kitchen.view', branchId);
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      await this.branch(tx, tenantId, branchId);
      await ensureStations(tx, tenantId, branchId);
      return tx.kitchenStation.findMany({
        where: { branchId },
        orderBy: { sortOrder: 'asc' },
        select: STATION_SELECT,
      });
    });
  }

  async saveStation(
    auth: AuthContext,
    branchId: string,
    stationId: string | null,
    input: z.infer<typeof kitchenStationSchema>,
    meta: RequestMeta,
  ): Promise<KitchenStationView> {
    assertBranchAccess(auth, branchId);
    assertCan(auth, 'branch.manage', branchId);
    const tenantId = tenantOf(auth);
    try {
      return await this.prisma.withTenant(tenantId, async (tx) => {
        await this.branch(tx, tenantId, branchId);
        let before: KitchenStationView | null = null;
        let saved: KitchenStationView;
        if (stationId) {
          before = await tx.kitchenStation.findFirst({
            where: { id: stationId, branchId },
            select: STATION_SELECT,
          });
          if (!before) throw new NotFoundException('İstasyon bulunamadı.');
          if (!input.isActive && before.isActive) {
            const active = await tx.kitchenStation.count({ where: { branchId, isActive: true } });
            if (active <= 1)
              throw new ConflictException('Şubede en az bir aktif istasyon kalmalı.');
          }
          saved = await tx.kitchenStation.update({
            where: { id: stationId },
            data: input,
            select: STATION_SELECT,
          });
        } else {
          const last = await tx.kitchenStation.aggregate({
            where: { branchId },
            _max: { sortOrder: true },
          });
          saved = await tx.kitchenStation.create({
            data: { tenantId, branchId, ...input, sortOrder: (last._max.sortOrder ?? -1) + 1 },
            select: STATION_SELECT,
          });
        }
        await this.audit.record(tx, {
          tenantId,
          branchId,
          actorUserId: auth.userId,
          action: stationId ? 'kitchen_station.updated' : 'kitchen_station.created',
          entityType: 'kitchen_station',
          entityId: saved.id,
          before: before ? { ...before } : undefined,
          after: { ...saved },
          meta,
        });
        return saved;
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const message = 'Bu şubede aynı adda bir istasyon var.';
        throw new ConflictException({ message, details: [{ path: 'name', message }] });
      }
      throw err;
    }
  }

  // --- helpers -------------------------------------------------------------------------

  private async branch(tx: Tx, tenantId: string, branchId: string) {
    const b = await tx.branch.findFirst({
      where: { id: branchId, tenantId, deletedAt: null },
      select: { id: true },
    });
    if (!b) throw new NotFoundException('Şube bulunamadı.');
  }

  private async lockTicket(tx: Tx, auth: AuthContext, ticketId: string) {
    await tx.$queryRaw`SELECT id FROM kitchen_tickets WHERE id = ${ticketId}::uuid FOR UPDATE`;
    const ticket = await tx.kitchenTicket.findFirst({
      where: { id: ticketId },
      select: {
        id: true,
        orderId: true,
        branchId: true,
        status: true,
        startedAt: true,
        order: { select: { tableId: true } },
      },
    });
    if (!ticket || !canAccessBranch(auth, ticket.branchId))
      throw new NotFoundException('Fiş bulunamadı.');
    assertCan(auth, 'kitchen.process', ticket.branchId);
    return ticket;
  }

  private async ticket(tx: Tx, ticketId: string): Promise<KitchenTicketView> {
    const row = await tx.kitchenTicket.findUniqueOrThrow({
      where: { id: ticketId },
      select: TICKET_SELECT,
    });
    return ticketView(row, await this.allergenNames(tx));
  }

  private async allergenNames(tx: Tx): Promise<Names> {
    const rows = await tx.allergen.findMany({ select: { code: true, nameTr: true } });
    return new Map(rows.map((r) => [r.code, r.nameTr]));
  }
}
