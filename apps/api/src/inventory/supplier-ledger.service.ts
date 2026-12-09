import {
  ConflictException,
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import type { z } from 'zod';
import type { SupplierBalanceRow, SupplierLedger } from '@cosmospos/types';
import type { supplierTransactionSchema } from '@cosmospos/validation';
import { AuditService } from '../audit/audit.service.js';
import { assertBranchAccess, assertCan, tenantOf, type AuthContext } from '../auth/auth-context.js';
import type { RequestMeta } from '../common/request-meta.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import { ledgerTotals } from './supplier-ledger.js';
import { localDay } from '../pos/day-range.js';

const day = (d: Date) => d.toISOString().slice(0, 10);
const today = () => localDay();

/**
 * Supplier current accounts (cari): supplier invoices raise what we owe, payments
 * lower it. Rows are never deleted; a wrong entry is voided with a reason. This is
 * debt tracking only — food cost and expenses in the profit report are unaffected.
 */
@Injectable()
export class SupplierLedgerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async balances(auth: AuthContext): Promise<SupplierBalanceRow[]> {
    assertCan(auth, 'report.financial', null);
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const [suppliers, rows] = await Promise.all([
        tx.supplier.findMany({
          where: { tenantId },
          select: { id: true, name: true },
          orderBy: { name: 'asc' },
        }),
        tx.supplierTransaction.findMany({
          where: { tenantId, voidedAt: null },
          select: {
            supplierId: true,
            type: true,
            amountMinor: true,
            occurredOn: true,
            dueOn: true,
          },
        }),
      ]);
      const t = today();
      return suppliers
        .map((s) => {
          const mine = rows.filter((r) => r.supplierId === s.id);
          const totals = ledgerTotals(
            mine.map((r) => ({
              type: r.type,
              amountMinor: r.amountMinor,
              occurredOn: day(r.occurredOn),
              dueOn: r.dueOn ? day(r.dueOn) : null,
            })),
            t,
          );
          const last =
            mine
              .map((r) => day(r.occurredOn))
              .sort()
              .at(-1) ?? null;
          return {
            supplierId: s.id,
            name: s.name,
            balanceMinor: totals.balanceMinor,
            overdueMinor: totals.overdueMinor,
            lastTransactionOn: last,
          };
        })
        .filter((r) => r.lastTransactionOn !== null);
    });
  }

  private async load(
    tx: Tx,
    tenantId: string,
    supplierId: string,
    includeVoided: boolean,
  ): Promise<SupplierLedger> {
    const supplier = await tx.supplier.findFirst({
      where: { id: supplierId, tenantId },
      select: { id: true, name: true },
    });
    if (!supplier) throw new NotFoundException('Tedarikçi bulunamadı.');
    const rows = await tx.supplierTransaction.findMany({
      where: { supplierId },
      orderBy: [{ occurredOn: 'asc' }, { createdAt: 'asc' }],
    });
    const userIds = [...new Set(rows.map((r) => r.createdById))];
    const branchIds = [...new Set(rows.map((r) => r.branchId).filter((x): x is string => !!x))];
    const [users, branches] = await Promise.all([
      tx.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } }),
      tx.branch.findMany({ where: { id: { in: branchIds } }, select: { id: true, name: true } }),
    ]);
    const live = rows.filter((r) => !r.voidedAt);
    const totals = ledgerTotals(
      live.map((r) => ({
        type: r.type,
        amountMinor: r.amountMinor,
        occurredOn: day(r.occurredOn),
        dueOn: r.dueOn ? day(r.dueOn) : null,
      })),
      today(),
    );
    let running = 0;
    const transactions = rows.map((r) => {
      if (!r.voidedAt) running += r.type === 'invoice' ? r.amountMinor : -r.amountMinor;
      return {
        id: r.id,
        type: r.type,
        amountMinor: r.amountMinor,
        occurredOn: day(r.occurredOn),
        dueOn: r.dueOn ? day(r.dueOn) : null,
        method: r.method,
        branch: branches.find((b) => b.id === r.branchId) ?? null,
        reference: r.reference,
        description: r.description,
        createdBy: users.find((u) => u.id === r.createdById)?.fullName ?? null,
        createdAt: r.createdAt.toISOString(),
        voided: r.voidedAt ? { at: r.voidedAt.toISOString(), reason: r.voidReason! } : null,
        balanceMinor: r.voidedAt ? null : running,
      };
    });
    return {
      supplier,
      ...totals,
      transactions: (includeVoided
        ? transactions
        : transactions.filter((x) => !x.voided)
      ).reverse(),
    };
  }

  async ledger(
    auth: AuthContext,
    supplierId: string,
    includeVoided: boolean,
  ): Promise<SupplierLedger> {
    assertCan(auth, 'report.financial', null);
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, (tx) =>
      this.load(tx, tenantId, supplierId, includeVoided),
    );
  }

  async record(
    auth: AuthContext,
    supplierId: string,
    input: z.infer<typeof supplierTransactionSchema>,
    meta: RequestMeta,
  ): Promise<SupplierLedger> {
    assertCan(auth, 'expense.manage', null);
    if (input.branchId) assertBranchAccess(auth, input.branchId);
    // One day of slack: the business day can be ahead of UTC (e.g. Türkiye after midnight).
    if (input.occurredOn > day(new Date(Date.now() + 86_400_000))) {
      const message = 'İleri tarihli kayıt girilemez.';
      throw new BadRequestException({ message, details: [{ path: 'occurredOn', message }] });
    }
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const supplier = await tx.supplier.findFirst({ where: { id: supplierId, tenantId } });
      if (!supplier) throw new NotFoundException('Tedarikçi bulunamadı.');
      const row = await tx.supplierTransaction.create({
        data: {
          tenantId,
          supplierId,
          branchId: input.branchId,
          type: input.type,
          amountMinor: input.amountMinor,
          occurredOn: new Date(`${input.occurredOn}T00:00:00Z`),
          dueOn: input.dueOn ? new Date(`${input.dueOn}T00:00:00Z`) : null,
          method: input.method,
          reference: input.reference,
          description: input.description,
          createdById: auth.userId,
        },
      });
      await this.audit.record(tx, {
        tenantId,
        branchId: input.branchId,
        actorUserId: auth.userId,
        action: `supplier.${input.type}_recorded`,
        entityType: 'supplier_transaction',
        entityId: row.id,
        after: {
          supplierId,
          type: input.type,
          amountMinor: input.amountMinor,
          reference: input.reference,
        },
        meta,
      });
      return this.load(tx, tenantId, supplierId, false);
    });
  }

  async void(
    auth: AuthContext,
    id: string,
    reason: string,
    meta: RequestMeta,
  ): Promise<SupplierLedger> {
    assertCan(auth, 'expense.manage', null);
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      await tx.$queryRaw`SELECT id FROM supplier_transactions WHERE id = ${id}::uuid FOR UPDATE`;
      const row = await tx.supplierTransaction.findFirst({ where: { id, tenantId } });
      if (!row) throw new NotFoundException('Kayıt bulunamadı.');
      if (row.voidedAt) throw new ConflictException('Bu kayıt zaten iptal edilmiş.');
      await tx.supplierTransaction.update({
        where: { id },
        data: { voidedAt: new Date(), voidedById: auth.userId, voidReason: reason },
      });
      await this.audit.record(tx, {
        tenantId,
        branchId: row.branchId,
        actorUserId: auth.userId,
        action: 'supplier.transaction_voided',
        entityType: 'supplier_transaction',
        entityId: id,
        before: { type: row.type, amountMinor: row.amountMinor },
        after: { reason },
        meta,
      });
      return this.load(tx, tenantId, row.supplierId, false);
    });
  }
}
