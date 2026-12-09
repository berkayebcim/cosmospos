import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { z } from 'zod';
import type { DiningAreaView, FloorPlan, TableView } from '@cosmospos/types';
import type { diningAreaSchema, tableLayoutSchema, tableSchema } from '@cosmospos/validation';
import { AuditService } from '../audit/audit.service.js';
import { assertBranchAccess, assertCan, tenantOf, type AuthContext } from '../auth/auth-context.js';
import type { RequestMeta } from '../common/request-meta.js';
import { API_ENV, type ApiEnv } from '../config/env.js';
import { Prisma } from '../generated/prisma/client.js';
import { EntitlementsService } from '../tenancy/entitlements.service.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import { qrPng, qrSheetPdf } from './qr-render.js';

const TABLE_SELECT = {
  id: true,
  branchId: true,
  areaId: true,
  number: true,
  name: true,
  capacity: true,
  status: true,
  isActive: true,
  posX: true,
  posY: true,
  width: true,
  height: true,
  shape: true,
  qrCodes: {
    where: { status: 'active' },
    select: { id: true, token: true, createdAt: true },
    take: 1,
  },
} satisfies Prisma.DiningTableSelect;
type TableRow = Prisma.DiningTableGetPayload<{ select: typeof TABLE_SELECT }>;

/** 18 random bytes → 24 base64url characters (144 bits). */
export const newQrToken = () => randomBytes(18).toString('base64url');

export const tableLabel = (t: { number: number; name: string | null }) =>
  t.name ? `Masa ${t.number} · ${t.name}` : `Masa ${t.number}`;

function isUnique(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}

function tableConflict(err: unknown): never {
  if (isUnique(err)) {
    const message = 'Bu şubede aynı numaralı bir masa zaten var.';
    throw new ConflictException({ message, details: [{ path: 'number', message }] });
  }
  throw err;
}

function areaConflict(err: unknown): never {
  if (isUnique(err)) {
    const message = 'Bu şubede aynı adda bir bölüm zaten var.';
    throw new ConflictException({ message, details: [{ path: 'name', message }] });
  }
  throw err;
}

/** Dining areas, tables (floor plan) and table QR codes of a branch. */
@Injectable()
export class TablesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly entitlements: EntitlementsService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  qrUrl(token: string): string {
    return `${this.env.APP_PUBLIC_URL.replace(/\/+$/, '')}/q/${token}`;
  }

  private view(t: TableRow): TableView {
    const qr = t.qrCodes[0];
    return {
      id: t.id,
      branchId: t.branchId,
      areaId: t.areaId,
      number: t.number,
      name: t.name,
      capacity: t.capacity,
      status: t.status,
      isActive: t.isActive,
      posX: t.posX,
      posY: t.posY,
      width: t.width,
      height: t.height,
      shape: t.shape,
      qr: qr
        ? {
            id: qr.id,
            token: qr.token,
            url: this.qrUrl(qr.token),
            createdAt: qr.createdAt.toISOString(),
          }
        : null,
    };
  }

  async floorPlan(auth: AuthContext, branchId: string): Promise<FloorPlan> {
    assertBranchAccess(auth, branchId);
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const branch = await this.branch(tx, tenantId, branchId);
      const [areas, tables] = await Promise.all([
        tx.diningArea.findMany({
          where: { branchId },
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
          select: {
            id: true,
            branchId: true,
            name: true,
            sortOrder: true,
            isActive: true,
            _count: { select: { tables: { where: { isActive: true } } } },
          },
        }),
        tx.diningTable.findMany({
          where: { branchId },
          orderBy: { number: 'asc' },
          select: TABLE_SELECT,
        }),
      ]);
      return {
        branch: { id: branch.id, name: branch.name },
        areas: areas.map((a): DiningAreaView => ({
          id: a.id,
          branchId: a.branchId,
          name: a.name,
          sortOrder: a.sortOrder,
          isActive: a.isActive,
          tableCount: a._count.tables,
        })),
        tables: tables.map((t) => this.view(t)),
      };
    });
  }

  // --- areas ---------------------------------------------------------------------------

  async createArea(
    auth: AuthContext,
    branchId: string,
    input: z.infer<typeof diningAreaSchema>,
    meta: RequestMeta,
  ) {
    assertCan(auth, 'table.manage', branchId);
    const tenantId = tenantOf(auth);
    return this.prisma
      .withTenant(tenantId, async (tx) => {
        await this.branch(tx, tenantId, branchId);
        const last = await tx.diningArea.aggregate({
          where: { branchId },
          _max: { sortOrder: true },
        });
        const area = await tx.diningArea.create({
          data: { tenantId, branchId, ...input, sortOrder: (last._max.sortOrder ?? -1) + 1 },
        });
        await this.audit.record(tx, {
          tenantId,
          branchId,
          actorUserId: auth.userId,
          action: 'dining_area.created',
          entityType: 'dining_area',
          entityId: area.id,
          after: { name: area.name },
          meta,
        });
        return area;
      })
      .catch(areaConflict);
  }

  async updateArea(
    auth: AuthContext,
    branchId: string,
    areaId: string,
    input: z.infer<typeof diningAreaSchema>,
    meta: RequestMeta,
  ) {
    assertCan(auth, 'table.manage', branchId);
    const tenantId = tenantOf(auth);
    return this.prisma
      .withTenant(tenantId, async (tx) => {
        const before = await this.area(tx, branchId, areaId);
        const area = await tx.diningArea.update({ where: { id: areaId }, data: input });
        await this.audit.record(tx, {
          tenantId,
          branchId,
          actorUserId: auth.userId,
          action: 'dining_area.updated',
          entityType: 'dining_area',
          entityId: areaId,
          before: { name: before.name, isActive: before.isActive },
          after: { name: area.name, isActive: area.isActive },
          meta,
        });
        return area;
      })
      .catch(areaConflict);
  }

  /** Tables of a deleted area stay, without an area. */
  async deleteArea(auth: AuthContext, branchId: string, areaId: string, meta: RequestMeta) {
    assertCan(auth, 'table.manage', branchId);
    const tenantId = tenantOf(auth);
    await this.prisma.withTenant(tenantId, async (tx) => {
      const area = await this.area(tx, branchId, areaId);
      await tx.diningArea.delete({ where: { id: areaId } });
      await this.audit.record(tx, {
        tenantId,
        branchId,
        actorUserId: auth.userId,
        action: 'dining_area.deleted',
        entityType: 'dining_area',
        entityId: areaId,
        before: { name: area.name },
        meta,
      });
    });
  }

  // --- tables --------------------------------------------------------------------------

  /** Creates the table and its first QR code in one transaction. */
  async createTable(
    auth: AuthContext,
    branchId: string,
    input: z.infer<typeof tableSchema>,
    meta: RequestMeta,
  ): Promise<TableView> {
    assertCan(auth, 'table.manage', branchId);
    const tenantId = tenantOf(auth);
    return this.prisma
      .withTenant(tenantId, async (tx) => {
        await this.branch(tx, tenantId, branchId);
        if (input.areaId) await this.area(tx, branchId, input.areaId);
        await this.entitlements.assertWithinLimit(
          tx,
          tenantId,
          'limit.tables',
          await tx.diningTable.count({ where: { tenantId } }),
        );
        const table = await tx.diningTable.create({
          data: { tenantId, branchId, ...input },
          select: { id: true },
        });
        await tx.qrCode.create({
          data: {
            tenantId,
            branchId,
            tableId: table.id,
            token: newQrToken(),
            createdById: auth.userId,
          },
        });
        const row = await this.table(tx, branchId, table.id);
        await this.audit.record(tx, {
          tenantId,
          branchId,
          actorUserId: auth.userId,
          action: 'table.created',
          entityType: 'table',
          entityId: table.id,
          after: { number: row.number, capacity: row.capacity },
          meta,
        });
        return this.view(row);
      })
      .catch(tableConflict);
  }

  async updateTable(
    auth: AuthContext,
    branchId: string,
    tableId: string,
    input: z.infer<typeof tableSchema>,
    meta: RequestMeta,
  ): Promise<TableView> {
    assertCan(auth, 'table.manage', branchId);
    const tenantId = tenantOf(auth);
    return this.prisma
      .withTenant(tenantId, async (tx) => {
        const before = await this.table(tx, branchId, tableId);
        if (input.areaId) await this.area(tx, branchId, input.areaId);
        if (!input.isActive && before.isActive) await this.assertNoOpenSession(tx, tableId);
        await tx.diningTable.update({ where: { id: tableId }, data: input });
        const row = await this.table(tx, branchId, tableId);
        await this.audit.record(tx, {
          tenantId,
          branchId,
          actorUserId: auth.userId,
          action: 'table.updated',
          entityType: 'table',
          entityId: tableId,
          before: { number: before.number, capacity: before.capacity, isActive: before.isActive },
          after: { number: row.number, capacity: row.capacity, isActive: row.isActive },
          meta,
        });
        return this.view(row);
      })
      .catch(tableConflict);
  }

  /** Saves dragged positions; tables may not overlap. */
  async saveLayout(
    auth: AuthContext,
    branchId: string,
    input: z.infer<typeof tableLayoutSchema>,
    meta: RequestMeta,
  ): Promise<void> {
    assertCan(auth, 'table.manage', branchId);
    const tenantId = tenantOf(auth);
    await this.prisma.withTenant(tenantId, async (tx) => {
      const ids = input.tables.map((t) => t.id);
      const found = await tx.diningTable.findMany({
        where: { branchId, id: { in: ids } },
        select: { id: true, areaId: true },
      });
      if (found.length !== ids.length) throw new NotFoundException('Masa bulunamadı.');
      const areaOf = new Map(found.map((t) => [t.id, t.areaId]));
      const placed = input.tables;
      for (let i = 0; i < placed.length; i++) {
        for (let j = i + 1; j < placed.length; j++) {
          const a = placed[i]!;
          const b = placed[j]!;
          if (areaOf.get(a.id) !== areaOf.get(b.id)) continue;
          const overlap =
            a.posX < b.posX + b.width &&
            b.posX < a.posX + a.width &&
            a.posY < b.posY + b.height &&
            b.posY < a.posY + a.height;
          if (overlap) throw new BadRequestException('Masalar üst üste gelemez.');
        }
      }
      for (const t of placed) {
        await tx.diningTable.update({
          where: { id: t.id },
          data: { posX: t.posX, posY: t.posY, width: t.width, height: t.height },
        });
      }
      await this.audit.record(tx, {
        tenantId,
        branchId,
        actorUserId: auth.userId,
        action: 'table.layout_saved',
        entityType: 'branch',
        entityId: branchId,
        after: { tables: placed.length },
        meta,
      });
    });
  }

  /**
   * Tables with order history are deactivated (QR revoked) instead of being
   * deleted, so past orders keep their table.
   */
  async deleteTable(auth: AuthContext, branchId: string, tableId: string, meta: RequestMeta) {
    assertCan(auth, 'table.manage', branchId);
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const row = await this.table(tx, branchId, tableId);
      await this.assertNoOpenSession(tx, tableId);
      const history =
        (await tx.order.count({ where: { tableId } })) +
        (await tx.tableSession.count({ where: { tableId } }));
      if (history > 0) {
        await tx.diningTable.update({ where: { id: tableId }, data: { isActive: false } });
        await tx.qrCode.updateMany({
          where: { tableId, status: 'active' },
          data: { status: 'revoked', revokedAt: new Date() },
        });
      } else {
        await tx.diningTable.delete({ where: { id: tableId } });
      }
      await this.audit.record(tx, {
        tenantId,
        branchId,
        actorUserId: auth.userId,
        action: history > 0 ? 'table.deactivated' : 'table.deleted',
        entityType: 'table',
        entityId: tableId,
        before: { number: row.number },
        meta,
      });
      return { deactivated: history > 0 };
    });
  }

  // --- QR ------------------------------------------------------------------------------

  /** Revokes the current code (printed cards stop working) and issues a new one. */
  async rotateQr(
    auth: AuthContext,
    branchId: string,
    tableId: string,
    meta: RequestMeta,
  ): Promise<TableView> {
    assertCan(auth, 'qr.manage', branchId);
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const row = await this.table(tx, branchId, tableId);
      if (!row.isActive) throw new BadRequestException('Pasif masa için QR oluşturulamaz.');
      await tx.qrCode.updateMany({
        where: { tableId, status: 'active' },
        data: { status: 'revoked', revokedAt: new Date() },
      });
      const qr = await tx.qrCode.create({
        data: { tenantId, branchId, tableId, token: newQrToken(), createdById: auth.userId },
      });
      await this.audit.record(tx, {
        tenantId,
        branchId,
        actorUserId: auth.userId,
        action: 'qr.rotated',
        entityType: 'table',
        entityId: tableId,
        after: { qrId: qr.id, number: row.number },
        meta,
      });
      return this.view(await this.table(tx, branchId, tableId));
    });
  }

  async qrImage(
    auth: AuthContext,
    branchId: string,
    tableId: string,
  ): Promise<{ png: Buffer; filename: string }> {
    assertCan(auth, 'qr.manage', branchId);
    const tenantId = tenantOf(auth);
    const row = await this.prisma.withTenant(tenantId, (tx) => this.table(tx, branchId, tableId));
    const qr = row.qrCodes[0];
    if (!qr) throw new NotFoundException('Bu masanın aktif QR kodu yok.');
    return { png: await qrPng(this.qrUrl(qr.token)), filename: `masa-${row.number}-qr.png` };
  }

  /** Printable A4 sheet; `tableIds` empty = every active table of the branch. */
  async qrSheet(auth: AuthContext, branchId: string, tableIds: string[]): Promise<Buffer> {
    assertCan(auth, 'qr.manage', branchId);
    const tenantId = tenantOf(auth);
    const { tenant, branch, tables } = await this.prisma.withTenant(tenantId, async (tx) => {
      const b = await this.branch(tx, tenantId, branchId);
      const t = await tx.tenant.findUniqueOrThrow({
        where: { id: tenantId },
        select: { name: true },
      });
      const rows = await tx.diningTable.findMany({
        where: { branchId, isActive: true, ...(tableIds.length ? { id: { in: tableIds } } : {}) },
        orderBy: { number: 'asc' },
        select: { ...TABLE_SELECT, area: { select: { name: true } } },
      });
      return { tenant: t, branch: b, tables: rows };
    });
    const cards = tables
      .filter((t) => t.qrCodes[0])
      .map((t) => ({
        url: this.qrUrl(t.qrCodes[0]!.token),
        tableLabel: tableLabel(t),
        areaName: t.area?.name ?? null,
      }));
    if (cards.length === 0) throw new BadRequestException('Yazdırılacak aktif masa yok.');
    return qrSheetPdf(tenant.name, branch.name, cards);
  }

  // --- helpers -------------------------------------------------------------------------

  private async branch(tx: Tx, tenantId: string, branchId: string) {
    const b = await tx.branch.findFirst({
      where: { id: branchId, tenantId, deletedAt: null },
      select: { id: true, name: true },
    });
    if (!b) throw new NotFoundException('Şube bulunamadı.');
    return b;
  }

  private async area(tx: Tx, branchId: string, areaId: string) {
    const a = await tx.diningArea.findFirst({ where: { id: areaId, branchId } });
    if (!a) {
      const message = 'Bölüm bulunamadı.';
      throw new NotFoundException({ message, details: [{ path: 'areaId', message }] });
    }
    return a;
  }

  private async table(tx: Tx, branchId: string, tableId: string) {
    const t = await tx.diningTable.findFirst({
      where: { id: tableId, branchId },
      select: TABLE_SELECT,
    });
    if (!t) throw new NotFoundException('Masa bulunamadı.');
    return t;
  }

  private async assertNoOpenSession(tx: Tx, tableId: string) {
    const open = await tx.tableSession.count({ where: { tableId, status: 'open' } });
    if (open > 0) throw new ConflictException('Masada açık bir oturum var; önce hesabı kapatın.');
  }
}
