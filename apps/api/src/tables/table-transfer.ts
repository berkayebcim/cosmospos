import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { assertBranchAccess, assertCan, tenantOf, type AuthContext } from '../auth/auth-context.js';
import type { RequestMeta } from '../common/request-meta.js';
import { recalcCheck } from '../orders/checks.js';
import { refreshTableStatus } from '../orders/orders.service.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';

const OPEN_CHECK = ['open', 'partially_paid'] as const;

export interface TableTransferResult {
  mode: 'moved' | 'merged';
  sessionId: string;
  /** Checks that kept their own bill because they already had payments or discounts. */
  separateChecks: number;
}

/**
 * Moves a table's open session to another table (target empty) or merges it into
 * the target's open session. Unpaid, undiscounted bills are folded into the target's
 * bill; bills that already carry payments or discounts move as separate bills so no
 * financial record is rewritten.
 */
@Injectable()
export class TableTransferService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async transfer(
    auth: AuthContext,
    branchId: string,
    tableId: string,
    targetTableId: string,
    meta: RequestMeta,
  ): Promise<TableTransferResult> {
    assertBranchAccess(auth, branchId);
    assertCan(auth, 'order.update', branchId);
    if (tableId === targetTableId) {
      const message = 'Hedef masa aynı masa olamaz.';
      throw new BadRequestException({ message, details: [{ path: 'targetTableId', message }] });
    }
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      // Lock both tables in a fixed order so two opposite transfers cannot deadlock.
      for (const id of [tableId, targetTableId].sort()) {
        await tx.$queryRaw`SELECT id FROM tables WHERE id = ${id}::uuid FOR UPDATE`;
      }
      const tables = await tx.diningTable.findMany({
        where: { id: { in: [tableId, targetTableId] }, branchId, isActive: true },
        select: { id: true, number: true },
      });
      const source = tables.find((t) => t.id === tableId);
      const target = tables.find((t) => t.id === targetTableId);
      if (!source) throw new NotFoundException('Masa bulunamadı.');
      if (!target) {
        const message = 'Hedef masa bulunamadı.';
        throw new NotFoundException({ message, details: [{ path: 'targetTableId', message }] });
      }
      const src = await tx.tableSession.findFirst({
        where: { tableId, status: 'open' },
        select: { id: true },
      });
      if (!src) throw new ConflictException('Bu masada açık hesap yok.');
      const dst = await tx.tableSession.findFirst({
        where: { tableId: targetTableId, status: 'open' },
        select: { id: true },
      });

      let result: TableTransferResult;
      if (!dst) {
        await tx.tableSession.update({ where: { id: src.id }, data: { tableId: targetTableId } });
        await tx.order.updateMany({
          where: { tableSessionId: src.id },
          data: { tableId: targetTableId },
        });
        await tx.waiterCall.updateMany({
          where: { tableSessionId: src.id },
          data: { tableId: targetTableId },
        });
        result = { mode: 'moved', sessionId: src.id, separateChecks: 0 };
      } else {
        result = await this.merge(tx, src.id, dst.id, targetTableId, auth.userId);
      }

      await refreshTableStatus(tx, tableId);
      await refreshTableStatus(tx, targetTableId);
      await this.audit.record(tx, {
        tenantId,
        branchId,
        actorUserId: auth.userId,
        action: result.mode === 'moved' ? 'table.session_moved' : 'table.session_merged',
        entityType: 'table_session',
        entityId: src.id,
        before: { tableNumber: source.number },
        after: {
          tableNumber: target.number,
          intoSessionId: result.sessionId,
          separateChecks: result.separateChecks,
        },
        meta,
      });
      return result;
    });
  }

  private async merge(
    tx: Tx,
    srcId: string,
    dstId: string,
    targetTableId: string,
    userId: string,
  ): Promise<TableTransferResult> {
    const main = await tx.check.findFirst({
      where: { tableSessionId: dstId, parentCheckId: null, status: { in: [...OPEN_CHECK] } },
      orderBy: { openedAt: 'asc' },
      select: { id: true },
    });
    const checks = await tx.check.findMany({
      where: { tableSessionId: srcId },
      select: {
        id: true,
        status: true,
        paidMinor: true,
        parentCheckId: true,
        _count: { select: { adjustments: true, childChecks: true } },
      },
    });
    let separate = 0;
    const now = new Date();
    for (const c of checks) {
      const foldable =
        main &&
        c.status === 'open' &&
        c.paidMinor === 0 &&
        c.parentCheckId === null &&
        c._count.adjustments === 0 &&
        c._count.childChecks === 0;
      if (foldable) {
        await tx.$queryRaw`SELECT id FROM checks WHERE id IN (${c.id}::uuid, ${main.id}::uuid) ORDER BY id FOR UPDATE`;
        await tx.checkItem.updateMany({ where: { checkId: c.id }, data: { checkId: main.id } });
        await tx.order.updateMany({ where: { checkId: c.id }, data: { checkId: main.id } });
        await recalcCheck(tx, c.id);
        await tx.check.update({
          where: { id: c.id },
          data: {
            status: 'void',
            mergedIntoId: main.id,
            tableSessionId: dstId,
            closedAt: now,
            closedById: userId,
          },
        });
      } else {
        if (['open', 'partially_paid', 'paid'].includes(c.status)) separate += 1;
        await tx.check.update({ where: { id: c.id }, data: { tableSessionId: dstId } });
      }
    }
    if (main) await recalcCheck(tx, main.id);
    await tx.order.updateMany({
      where: { tableSessionId: srcId },
      data: { tableSessionId: dstId, tableId: targetTableId },
    });
    await tx.waiterCall.updateMany({
      where: { tableSessionId: srcId },
      data: { tableSessionId: dstId, tableId: targetTableId },
    });
    await tx.tableSession.update({
      where: { id: srcId },
      data: { status: 'merged', mergedIntoId: dstId, closedAt: now, closedById: userId },
    });
    return { mode: 'merged', sessionId: dstId, separateChecks: separate };
  }
}
