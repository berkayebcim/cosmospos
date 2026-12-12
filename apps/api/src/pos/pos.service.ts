import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { z } from 'zod';
import type {
  CheckDetail,
  CheckSummary,
  DaySummary,
  Paginated,
  PaymentListItem,
  PaymentView,
  PosPaymentMethod,
} from '@cosmospos/types';
import type {
  checkDiscountSchema,
  checkListQuerySchema,
  dayCloseSchema,
  paymentCreateSchema,
  refundCreateSchema,
  refundResolveSchema,
} from '@cosmospos/validation';
import { customerStats } from '../customers/customer-stats.js';
import { AuditService } from '../audit/audit.service.js';
import {
  assertBranchAccess,
  assertCan,
  canAccessBranch,
  tenantOf,
  type AuthContext,
} from '../auth/auth-context.js';
import type { RequestMeta } from '../common/request-meta.js';
import { Prisma } from '../generated/prisma/client.js';
import { onCheckPaid } from '../inventory/stock-flow.js';
import { recalcCheck, settleSession } from '../orders/checks.js';
import { PaymentsService } from '../payments/payments.service.js';
import { applyRefund, isCardProvider } from '../payments/refunds.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import { dayRange } from './day-range.js';

const OPEN: ('open' | 'partially_paid')[] = ['open', 'partially_paid'];
const FINISHED_ORDER = ['served', 'completed', 'cancelled', 'rejected'];

const SUMMARY_SELECT = {
  id: true,
  checkNumber: true,
  status: true,
  label: true,
  totalMinor: true,
  paidMinor: true,
  currency: true,
  openedAt: true,
  closedAt: true,
  tableSession: { select: { table: { select: { id: true, number: true, name: true } } } },
  orders: { select: { status: true } },
  _count: { select: { items: { where: { isVoided: false } } } },
} satisfies Prisma.CheckSelect;
type SummaryRow = Prisma.CheckGetPayload<{ select: typeof SUMMARY_SELECT }>;

function summary(c: SummaryRow): CheckSummary {
  return {
    id: c.id,
    checkNumber: c.checkNumber,
    status: c.status,
    table: c.tableSession?.table ?? null,
    label: c.label,
    itemCount: c._count.items,
    totalMinor: c.totalMinor,
    paidMinor: c.paidMinor,
    remainingMinor: Math.max(0, c.totalMinor - c.paidMinor),
    currency: c.currency,
    openedAt: c.openedAt.toISOString(),
    closedAt: c.closedAt?.toISOString() ?? null,
    inProgress: c.orders.filter((o) => !FINISHED_ORDER.includes(o.status)).length,
  };
}

interface PaymentMeta {
  tenderedMinor?: number | null;
  changeMinor?: number | null;
  reference?: string | null;
}

/**
 * Cash desk: checks, discounts, voids, payments recorded at the till
 * (cash, card on the restaurant's own terminal, other), refunds and the
 * end-of-day closure. Online card payments need a payment provider and are
 * not offered here (integration pending).
 */
@Injectable()
export class PosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly online: PaymentsService,
  ) {}

  async list(
    auth: AuthContext,
    branchId: string,
    q: z.infer<typeof checkListQuerySchema>,
  ): Promise<Paginated<CheckSummary>> {
    assertBranchAccess(auth, branchId);
    assertCan(auth, 'check.view', branchId);
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      await this.branch(tx, tenantId, branchId);
      const where: Prisma.CheckWhereInput = {
        branchId,
        status: q.status === 'open' ? { in: OPEN } : { in: ['paid', 'closed'] },
        // Open list hides empty checks (e.g. every order cancelled).
        ...(q.status === 'open' ? { totalMinor: { gt: 0 } } : {}),
      };
      const [total, rows] = await Promise.all([
        tx.check.count({ where }),
        tx.check.findMany({
          where,
          orderBy: q.status === 'open' ? { openedAt: 'asc' } : { closedAt: 'desc' },
          skip: (q.page - 1) * q.pageSize,
          take: q.pageSize,
          select: SUMMARY_SELECT,
        }),
      ]);
      return { items: rows.map(summary), total, page: q.page, pageSize: q.pageSize };
    });
  }

  async detail(auth: AuthContext, checkId: string): Promise<CheckDetail> {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const c = await tx.check.findFirst({ where: { id: checkId }, select: { branchId: true } });
      if (!c || !canAccessBranch(auth, c.branchId))
        throw new NotFoundException('Adisyon bulunamadı.');
      assertCan(auth, 'check.view', c.branchId);
      return this.load(tx, checkId);
    });
  }

  async discount(
    auth: AuthContext,
    checkId: string,
    input: z.infer<typeof checkDiscountSchema>,
    meta: RequestMeta,
  ): Promise<CheckDetail> {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const check = await this.lockOpen(tx, auth, checkId, 'check.discount');
      const base = check.subtotalMinor - check.discountMinor;
      const amount =
        input.kind === 'percent'
          ? Math.round((check.subtotalMinor * input.value) / 100)
          : input.value;
      if (amount <= 0) throw new BadRequestException('İndirim tutarı sıfırdan büyük olmalı.');
      if (amount > base || check.totalMinor - amount < check.paidMinor) {
        throw new ConflictException('İndirim, ödenmemiş tutardan büyük olamaz.');
      }
      const adj = await tx.checkAdjustment.create({
        data: {
          tenantId,
          checkId,
          type: 'discount',
          amountMinor: amount,
          rateBps: input.kind === 'percent' ? input.value * 100 : null,
          reason: input.reason,
          createdById: auth.userId,
        },
        select: { id: true },
      });
      await recalcCheck(tx, checkId);
      await this.audit.record(tx, {
        tenantId,
        branchId: check.branchId,
        actorUserId: auth.userId,
        action: 'check.discount_applied',
        entityType: 'check',
        entityId: checkId,
        after: {
          adjustmentId: adj.id,
          amountMinor: amount,
          kind: input.kind,
          value: input.value,
          reason: input.reason,
        },
        meta,
      });
      return this.load(tx, checkId);
    });
  }

  /** Recognise the guest at the till; every order of the check (and later ones) is linked. */
  async setCustomer(
    auth: AuthContext,
    checkId: string,
    customerId: string | null,
    meta: RequestMeta,
  ): Promise<CheckDetail> {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const check = await this.lockOpen(tx, auth, checkId, 'payment.collect');
      if (customerId) {
        const c = await tx.customer.count({ where: { id: customerId, tenantId, deletedAt: null } });
        if (!c) {
          const message = 'Müşteri bulunamadı.';
          throw new NotFoundException({ message, details: [{ path: 'customerId', message }] });
        }
      }
      const before = await tx.check.findUniqueOrThrow({
        where: { id: checkId },
        select: { customerId: true },
      });
      await tx.check.update({ where: { id: checkId }, data: { customerId } });
      await tx.order.updateMany({ where: { checkId }, data: { customerId } });
      await this.audit.record(tx, {
        tenantId,
        branchId: check.branchId,
        actorUserId: auth.userId,
        action: customerId ? 'check.customer_linked' : 'check.customer_unlinked',
        entityType: 'check',
        entityId: checkId,
        before: { customerId: before.customerId },
        after: { customerId },
        meta,
      });
      return this.load(tx, checkId);
    });
  }

  /** Discounts are a ledger: a wrong one is reversed by a counter-entry, never edited. */
  async reverseDiscount(
    auth: AuthContext,
    checkId: string,
    adjustmentId: string,
    meta: RequestMeta,
  ): Promise<CheckDetail> {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const check = await this.lockOpen(tx, auth, checkId, 'check.discount');
      const adj = await tx.checkAdjustment.findFirst({
        where: { id: adjustmentId, checkId, type: 'discount' },
        select: { id: true, amountMinor: true, reason: true },
      });
      if (!adj) throw new NotFoundException('İndirim bulunamadı.');
      const reversed = await tx.checkAdjustment.count({ where: { reversesId: adj.id } });
      if (reversed > 0) throw new ConflictException('Bu indirim zaten geri alınmış.');
      try {
        await tx.checkAdjustment.create({
          data: {
            tenantId,
            checkId,
            type: 'discount_reversal',
            amountMinor: adj.amountMinor,
            reversesId: adj.id,
            reason: `Geri alındı: ${adj.reason}`.slice(0, 280),
            createdById: auth.userId,
          },
        });
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          throw new ConflictException('Bu indirim zaten geri alınmış.');
        }
        throw err;
      }
      await recalcCheck(tx, checkId);
      await this.audit.record(tx, {
        tenantId,
        branchId: check.branchId,
        actorUserId: auth.userId,
        action: 'check.discount_reversed',
        entityType: 'check',
        entityId: checkId,
        before: { adjustmentId: adj.id, amountMinor: adj.amountMinor, reason: adj.reason },
        meta,
      });
      return this.load(tx, checkId);
    });
  }

  /** Removes a line from the bill (comp / wrong entry). Kept on the check as voided. */
  async voidItem(
    auth: AuthContext,
    checkId: string,
    checkItemId: string,
    reason: string,
    meta: RequestMeta,
  ): Promise<CheckDetail> {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const check = await this.lockOpen(tx, auth, checkId, 'check.manage');
      const item = await tx.checkItem.findFirst({
        where: { id: checkItemId, checkId },
        select: {
          id: true,
          isVoided: true,
          amountMinor: true,
          orderItem: { select: { productName: true, quantity: true } },
        },
      });
      if (!item) throw new NotFoundException('Adisyon satırı bulunamadı.');
      if (item.isVoided) throw new ConflictException('Bu satır zaten iptal edilmiş.');
      if (check.totalMinor - item.amountMinor < check.paidMinor) {
        throw new ConflictException('Ödenen tutar yeni toplamı aşıyor; önce iade yapın.');
      }
      await tx.checkItem.update({ where: { id: item.id }, data: { isVoided: true } });
      await recalcCheck(tx, checkId);
      // A discount larger than what is left would make the total negative: cap is applied in recalc.
      await this.audit.record(tx, {
        tenantId,
        branchId: check.branchId,
        actorUserId: auth.userId,
        action: 'check.item_voided',
        entityType: 'check',
        entityId: checkId,
        before: {
          checkItemId: item.id,
          product: item.orderItem.productName,
          quantity: item.orderItem.quantity,
          amountMinor: item.amountMinor,
        },
        after: { reason },
        meta,
      });
      await this.afterChange(tx, tenantId, checkId, auth.userId);
      return this.load(tx, checkId);
    });
  }

  async pay(
    auth: AuthContext,
    checkId: string,
    input: z.infer<typeof paymentCreateSchema>,
    meta: RequestMeta,
  ): Promise<CheckDetail> {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const existing = await tx.payment.findFirst({
        where: { tenantId, idempotencyKey: input.idempotencyKey },
        select: { checkId: true },
      });
      if (existing) {
        if (existing.checkId !== checkId) {
          throw new ConflictException('Bu işlem anahtarı başka bir ödeme için kullanılmış.');
        }
        await this.lockOpen(tx, auth, checkId, 'payment.collect', true);
        return this.load(tx, checkId);
      }

      const check = await this.lockOpen(tx, auth, checkId, 'payment.collect');
      const remaining = check.totalMinor - check.paidMinor;
      if (remaining <= 0) throw new ConflictException('Bu adisyonda ödenecek tutar kalmadı.');
      if (input.amountMinor > remaining) {
        throw new ConflictException({
          message: 'Tutar kalan borçtan fazla.',
          details: [{ path: 'amountMinor', message: 'Tutar kalan borçtan fazla.' }],
        });
      }
      const now = new Date();
      const metadata: PaymentMeta = {
        reference: input.reference?.trim() || null,
        tenderedMinor: input.method === 'cash' ? (input.tenderedMinor ?? null) : null,
        changeMinor:
          input.method === 'cash' && input.tenderedMinor
            ? input.tenderedMinor - input.amountMinor - input.tipMinor
            : null,
      };
      const payment = await tx.payment.create({
        data: {
          tenantId,
          branchId: check.branchId,
          checkId,
          method: input.method,
          status: 'succeeded',
          amountMinor: input.amountMinor,
          tipMinor: input.tipMinor,
          currency: check.currency,
          idempotencyKey: input.idempotencyKey,
          collectedById: auth.userId,
          collectedAt: now,
          metadata: metadata as Prisma.InputJsonObject,
        },
        select: { id: true },
      });
      await tx.paymentTransaction.create({
        data: {
          tenantId,
          paymentId: payment.id,
          type: 'record',
          status: 'succeeded',
          amountMinor: input.amountMinor + input.tipMinor,
          providerRef: metadata.reference ?? null,
        },
      });
      const paid = check.paidMinor + input.amountMinor;
      await tx.check.update({
        where: { id: checkId },
        data: {
          paidMinor: paid,
          tipMinor: { increment: input.tipMinor },
          status: paid >= check.totalMinor ? 'paid' : 'partially_paid',
        },
      });
      if (paid >= check.totalMinor) {
        await onCheckPaid(tx, tenantId, check.branchId, checkId, auth.userId);
      }
      await this.audit.record(tx, {
        tenantId,
        branchId: check.branchId,
        actorUserId: auth.userId,
        action: 'payment.collected',
        entityType: 'payment',
        entityId: payment.id,
        after: {
          checkId,
          method: input.method,
          amountMinor: input.amountMinor,
          tipMinor: input.tipMinor,
        },
        meta,
      });
      await this.afterChange(tx, tenantId, checkId, auth.userId);
      return this.load(tx, checkId);
    });
  }

  async refund(
    auth: AuthContext,
    paymentId: string,
    input: z.infer<typeof refundCreateSchema>,
    meta: RequestMeta,
  ): Promise<CheckDetail> {
    const tenantId = tenantOf(auth);
    const { checkId, pendingRefundId } = await this.prisma.withTenant(tenantId, async (tx) => {
      await tx.$queryRaw`SELECT id FROM payments WHERE id = ${paymentId}::uuid FOR UPDATE`;
      const payment = await tx.payment.findFirst({
        where: { id: paymentId },
        select: {
          id: true,
          branchId: true,
          checkId: true,
          status: true,
          amountMinor: true,
          refundedMinor: true,
          method: true,
          provider: true,
        },
      });
      if (!payment || !canAccessBranch(auth, payment.branchId))
        throw new NotFoundException('Ödeme bulunamadı.');
      assertCan(auth, 'payment.refund', payment.branchId);

      const dup = await tx.refund.findFirst({
        where: { tenantId, idempotencyKey: input.idempotencyKey },
        select: { paymentId: true },
      });
      if (dup) {
        if (dup.paymentId !== paymentId)
          throw new ConflictException('Bu işlem anahtarı başka bir iade için kullanılmış.');
        return { checkId: payment.checkId, pendingRefundId: null };
      }
      if (!['succeeded', 'partially_refunded'].includes(payment.status)) {
        throw new ConflictException('Bu ödeme iade edilemez.');
      }
      // A refund still waiting for the provider keeps its amount reserved.
      const waiting = await tx.refund.aggregate({
        where: { paymentId, status: 'pending' },
        _sum: { amountMinor: true },
      });
      const refundable =
        payment.amountMinor - payment.refundedMinor - (waiting._sum.amountMinor ?? 0);
      if (input.amountMinor > refundable) {
        throw new ConflictException({
          message: 'İade tutarı, iade edilebilir tutardan fazla.',
          details: [
            { path: 'amountMinor', message: 'İade tutarı, iade edilebilir tutardan fazla.' },
          ],
        });
      }
      const refund = await tx.refund.create({
        data: {
          tenantId,
          paymentId,
          amountMinor: input.amountMinor,
          reason: input.reason,
          status: 'pending',
          idempotencyKey: input.idempotencyKey,
          requestedById: auth.userId,
          approvedById: auth.userId,
        },
        select: { id: true },
      });
      // Card payments go back through the provider, outside this transaction.
      if (isCardProvider(payment.provider)) {
        return { checkId: payment.checkId, pendingRefundId: refund.id };
      }
      await applyRefund(tx, { tenantId, refundId: refund.id, reference: null });
      await this.audit.record(tx, {
        tenantId,
        branchId: payment.branchId,
        actorUserId: auth.userId,
        action: 'payment.refunded',
        entityType: 'payment',
        entityId: paymentId,
        after: {
          refundId: refund.id,
          amountMinor: input.amountMinor,
          method: payment.method,
          reason: input.reason,
        },
        meta,
      });
      return { checkId: payment.checkId, pendingRefundId: null };
    });
    if (pendingRefundId) await this.online.executeRefund(tenantId, pendingRefundId, meta);
    return this.prisma.withTenant(tenantId, (tx) => this.load(tx, checkId));
  }

  /** Staff checked the provider's panel and settles a refund whose outcome is unknown. */
  async resolveRefund(
    auth: AuthContext,
    refundId: string,
    input: z.infer<typeof refundResolveSchema>,
    meta: RequestMeta,
  ): Promise<CheckDetail> {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const found = await tx.refund.findFirst({
        where: { id: refundId },
        select: { payment: { select: { id: true, branchId: true, checkId: true } } },
      });
      if (!found || !canAccessBranch(auth, found.payment.branchId))
        throw new NotFoundException('İade bulunamadı.');
      const { payment } = found;
      assertCan(auth, 'payment.refund', payment.branchId);
      await tx.$queryRaw`SELECT id FROM payments WHERE id = ${payment.id}::uuid FOR UPDATE`;
      const refund = await tx.refund.findUniqueOrThrow({ where: { id: refundId } });
      if (refund.status !== 'pending') throw new ConflictException('Bu iade zaten sonuçlanmış.');
      // The provider call itself may still be running.
      if (Date.now() - refund.createdAt.getTime() < 60_000)
        throw new ConflictException('İade hâlâ işleniyor; bir dakika sonra tekrar deneyin.');
      if (input.outcome === 'succeeded') {
        await applyRefund(tx, { tenantId, refundId, reference: null });
      } else {
        await tx.refund.update({ where: { id: refundId }, data: { status: 'failed' } });
      }
      await this.audit.record(tx, {
        tenantId,
        branchId: payment.branchId,
        actorUserId: auth.userId,
        action: 'payment.refund_resolved',
        entityType: 'payment',
        entityId: payment.id,
        after: { refundId, outcome: input.outcome, note: input.note },
        meta,
      });
      return this.load(tx, payment.checkId);
    });
  }

  /** Payments collected on a business day (branch time zone), newest first. */
  async payments(
    auth: AuthContext,
    branchId: string,
    date: string,
    page: number,
    pageSize: number,
  ): Promise<Paginated<PaymentListItem>> {
    assertBranchAccess(auth, branchId);
    assertCan(auth, 'payment.view', branchId);
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const branch = await tx.branch.findFirst({
        where: { id: branchId, tenantId, deletedAt: null },
        select: { timezone: true },
      });
      if (!branch) throw new NotFoundException('Şube bulunamadı.');
      const { start, end } = dayRange(date, branch.timezone);
      const where: Prisma.PaymentWhereInput = { branchId, collectedAt: { gte: start, lt: end } };
      const [total, rows] = await Promise.all([
        tx.payment.count({ where }),
        tx.payment.findMany({
          where,
          orderBy: { collectedAt: 'desc' },
          skip: (page - 1) * pageSize,
          take: pageSize,
          select: { id: true, checkId: true },
        }),
      ]);
      const items: PaymentListItem[] = [];
      const cache = new Map<string, CheckDetail>();
      for (const r of rows) {
        const detail = cache.get(r.checkId) ?? (await this.load(tx, r.checkId));
        cache.set(r.checkId, detail);
        const p = detail.payments.find((x) => x.id === r.id)!;
        items.push({
          ...p,
          check: { id: detail.id, checkNumber: detail.checkNumber, table: detail.table },
        });
      }
      return { items, total, page, pageSize };
    });
  }

  // --- end of day ---------------------------------------------------------------------

  async day(auth: AuthContext, branchId: string, date: string): Promise<DaySummary> {
    assertBranchAccess(auth, branchId);
    assertCan(auth, 'payment.view', branchId);
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, (tx) => this.summarize(tx, tenantId, branchId, date));
  }

  async closeDay(
    auth: AuthContext,
    branchId: string,
    input: z.infer<typeof dayCloseSchema>,
    meta: RequestMeta,
  ): Promise<DaySummary> {
    assertBranchAccess(auth, branchId);
    assertCan(auth, 'day_end.close', branchId);
    const tenantId = tenantOf(auth);
    try {
      return await this.prisma.withTenant(tenantId, async (tx) => {
        const s = await this.summarize(tx, tenantId, branchId, input.date);
        if (s.closure) throw new ConflictException('Bu gün için gün sonu zaten alınmış.');
        const { start } = dayRange(input.date, s.timezone);
        if (start.getTime() > Date.now())
          throw new BadRequestException('Gelecek bir gün için gün sonu alınamaz.');
        const closure = await tx.dayClosure.create({
          data: {
            tenantId,
            branchId,
            businessDate: new Date(`${input.date}T00:00:00Z`),
            expectedCashMinor: s.expectedCashMinor,
            countedCashMinor: input.countedCashMinor,
            differenceMinor: input.countedCashMinor - s.expectedCashMinor,
            totals: {
              payments: s.payments,
              refunds: s.refunds,
              grossMinor: s.grossMinor,
              refundMinor: s.refundMinor,
              netMinor: s.netMinor,
              tipMinor: s.tipMinor,
              discountMinor: s.discountMinor,
              voidedLines: s.voidedLines,
              orders: s.orders,
              openChecks: s.openChecks,
            } as Prisma.InputJsonObject,
            note: input.note?.trim() || null,
            closedById: auth.userId,
          },
          select: { id: true },
        });
        await this.audit.record(tx, {
          tenantId,
          branchId,
          actorUserId: auth.userId,
          action: 'day.closed',
          entityType: 'day_closure',
          entityId: closure.id,
          after: {
            date: input.date,
            expectedCashMinor: s.expectedCashMinor,
            countedCashMinor: input.countedCashMinor,
            netMinor: s.netMinor,
          },
          meta,
        });
        return this.summarize(tx, tenantId, branchId, input.date);
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('Bu gün için gün sonu zaten alınmış.');
      }
      throw err;
    }
  }

  // --- helpers -------------------------------------------------------------------------

  private async summarize(
    tx: Tx,
    tenantId: string,
    branchId: string,
    date: string,
  ): Promise<DaySummary> {
    const branch = await tx.branch.findFirst({
      where: { id: branchId, tenantId, deletedAt: null },
      select: { timezone: true, currency: true },
    });
    if (!branch) throw new NotFoundException('Şube bulunamadı.');
    const { start, end } = dayRange(date, branch.timezone);
    const range = { gte: start, lt: end };

    const [payments, refunds, discounts, voided, orders, cancelled, openChecks, closure] =
      await Promise.all([
        tx.payment.groupBy({
          by: ['method'],
          where: {
            branchId,
            collectedAt: range,
            status: { in: ['succeeded', 'partially_refunded', 'refunded'] },
          },
          _count: { _all: true },
          _sum: { amountMinor: true, tipMinor: true },
        }),
        tx.refund.findMany({
          where: { completedAt: range, status: 'succeeded', payment: { branchId } },
          select: { amountMinor: true, payment: { select: { method: true } } },
        }),
        tx.checkAdjustment.groupBy({
          by: ['type'],
          where: {
            type: { in: ['discount', 'discount_reversal'] },
            createdAt: range,
            check: { branchId },
          },
          _sum: { amountMinor: true },
        }),
        tx.auditLog.count({
          where: { tenantId, branchId, action: 'check.item_voided', createdAt: range },
        }),
        tx.order.count({ where: { branchId, createdAt: range } }),
        tx.order.count({
          where: { branchId, createdAt: range, status: { in: ['cancelled', 'rejected'] } },
        }),
        tx.check.count({ where: { branchId, status: { in: OPEN }, totalMinor: { gt: 0 } } }),
        tx.dayClosure.findFirst({
          where: { branchId, businessDate: new Date(`${date}T00:00:00Z`) },
          select: {
            id: true,
            countedCashMinor: true,
            differenceMinor: true,
            note: true,
            closedById: true,
            closedAt: true,
          },
        }),
      ]);

    const refundBy = new Map<PosPaymentMethod, { count: number; amountMinor: number }>();
    for (const r of refunds) {
      const cur = refundBy.get(r.payment.method) ?? { count: 0, amountMinor: 0 };
      refundBy.set(r.payment.method, {
        count: cur.count + 1,
        amountMinor: cur.amountMinor + r.amountMinor,
      });
    }
    const paymentRows = payments.map((p) => ({
      method: p.method,
      count: p._count._all,
      amountMinor: p._sum.amountMinor ?? 0,
      tipMinor: p._sum.tipMinor ?? 0,
    }));
    const gross = paymentRows.reduce((n, p) => n + p.amountMinor, 0);
    const tips = paymentRows.reduce((n, p) => n + p.tipMinor, 0);
    const refundTotal = refunds.reduce((n, r) => n + r.amountMinor, 0);
    const cash = paymentRows.find((p) => p.method === 'cash');
    const expectedCash =
      (cash?.amountMinor ?? 0) + (cash?.tipMinor ?? 0) - (refundBy.get('cash')?.amountMinor ?? 0);
    const closedBy = closure
      ? ((
          await tx.user.findUnique({
            where: { id: closure.closedById },
            select: { fullName: true },
          })
        )?.fullName ?? null)
      : null;

    return {
      date,
      timezone: branch.timezone,
      currency: branch.currency,
      payments: paymentRows,
      refunds: [...refundBy.entries()].map(([method, v]) => ({ method, ...v })),
      grossMinor: gross,
      refundMinor: refundTotal,
      netMinor: gross - refundTotal,
      tipMinor: tips,
      discountMinor:
        (discounts.find((d) => d.type === 'discount')?._sum.amountMinor ?? 0) -
        (discounts.find((d) => d.type === 'discount_reversal')?._sum.amountMinor ?? 0),
      voidedLines: voided,
      orders: { total: orders, cancelled },
      openChecks,
      expectedCashMinor: expectedCash,
      closure: closure
        ? {
            id: closure.id,
            countedCashMinor: closure.countedCashMinor,
            differenceMinor: closure.differenceMinor,
            note: closure.note,
            closedBy,
            closedAt: closure.closedAt.toISOString(),
          }
        : null,
    };
  }

  /** After money changes: close the table session when nothing is left to pay or serve. */
  private async afterChange(tx: Tx, tenantId: string, checkId: string, userId: string) {
    const c = await tx.check.findUniqueOrThrow({
      where: { id: checkId },
      select: { tableSessionId: true, status: true, totalMinor: true, paidMinor: true },
    });
    if (c.status === 'partially_paid' && c.paidMinor >= c.totalMinor) {
      await tx.check.update({ where: { id: checkId }, data: { status: 'paid' } });
    }
    if (c.tableSessionId) await settleSession(tx, tenantId, c.tableSessionId, userId);
  }

  private async lockOpen(
    tx: Tx,
    auth: AuthContext,
    checkId: string,
    permission: string,
    allowClosed = false,
  ) {
    await tx.$queryRaw`SELECT id FROM checks WHERE id = ${checkId}::uuid FOR UPDATE`;
    const check = await tx.check.findFirst({
      where: { id: checkId },
      select: {
        id: true,
        branchId: true,
        status: true,
        subtotalMinor: true,
        discountMinor: true,
        totalMinor: true,
        paidMinor: true,
        currency: true,
      },
    });
    if (!check || !canAccessBranch(auth, check.branchId))
      throw new NotFoundException('Adisyon bulunamadı.');
    assertCan(auth, permission, check.branchId);
    if (!allowClosed && !OPEN.includes(check.status as 'open')) {
      throw new ConflictException('Bu adisyon kapanmış; değişiklik yapılamaz.');
    }
    return check;
  }

  private async branch(tx: Tx, tenantId: string, branchId: string) {
    const b = await tx.branch.findFirst({
      where: { id: branchId, tenantId, deletedAt: null },
      select: { id: true },
    });
    if (!b) throw new NotFoundException('Şube bulunamadı.');
  }

  private async load(tx: Tx, checkId: string): Promise<CheckDetail> {
    const c = await tx.check.findUniqueOrThrow({
      where: { id: checkId },
      select: {
        ...SUMMARY_SELECT,
        subtotalMinor: true,
        discountMinor: true,
        serviceChargeMinor: true,
        taxMinor: true,
        tipMinor: true,
        refundedMinor: true,
        customer: { select: { id: true, fullName: true, phone: true, deletedAt: true } },
        branch: { select: { id: true, name: true, tenant: { select: { name: true } } } },
        items: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            amountMinor: true,
            taxMinor: true,
            isVoided: true,
            orderItem: {
              select: {
                productName: true,
                variantName: true,
                quantity: true,
                taxRateBps: true,
                status: true,
                modifiers: { select: { name: true, action: true } },
                order: { select: { id: true, orderNumber: true } },
              },
            },
          },
        },
        adjustments: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            type: true,
            amountMinor: true,
            rateBps: true,
            reversesId: true,
            reason: true,
            createdById: true,
            createdAt: true,
          },
        },
        payments: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            method: true,
            status: true,
            provider: true,
            amountMinor: true,
            tipMinor: true,
            refundedMinor: true,
            metadata: true,
            collectedById: true,
            collectedAt: true,
            refunds: {
              orderBy: { createdAt: 'asc' },
              select: {
                id: true,
                amountMinor: true,
                status: true,
                reason: true,
                requestedById: true,
                createdAt: true,
              },
            },
          },
        },
      },
    });
    const userIds = [
      ...c.adjustments.map((a) => a.createdById),
      ...c.payments.map((p) => p.collectedById),
      ...c.payments.flatMap((p) => p.refunds.map((r) => r.requestedById)),
    ].filter((x): x is string => Boolean(x));
    const users = userIds.length
      ? await tx.user.findMany({
          where: { id: { in: [...new Set(userIds)] } },
          select: { id: true, fullName: true },
        })
      : [];
    const name = (id: string | null) =>
      id ? (users.find((u) => u.id === id)?.fullName ?? null) : null;

    // KDV by rate on what is actually charged (discount spread proportionally).
    const live = c.items.filter((i) => !i.isVoided);
    const factor = c.subtotalMinor > 0 ? (c.subtotalMinor - c.discountMinor) / c.subtotalMinor : 0;
    const byRate = new Map<number, { base: number; tax: number }>();
    for (const i of live) {
      const cur = byRate.get(i.orderItem.taxRateBps) ?? { base: 0, tax: 0 };
      byRate.set(i.orderItem.taxRateBps, {
        base: cur.base + i.amountMinor,
        tax: cur.tax + i.taxMinor,
      });
    }

    const guest = c.customer && !c.customer.deletedAt ? c.customer : null;
    const stats = guest ? await customerStats(tx, guest.id) : null;
    return {
      ...summary(c),
      customer:
        guest && stats
          ? {
              id: guest.id,
              fullName: guest.fullName,
              phone: guest.phone,
              visits: stats.visits,
              spentMinor: stats.spentMinor,
              lastVisitAt: stats.lastVisitAt,
            }
          : null,
      branch: { id: c.branch.id, name: c.branch.name },
      restaurant: { name: c.branch.tenant.name },
      subtotalMinor: c.subtotalMinor,
      discountMinor: c.discountMinor,
      serviceChargeMinor: c.serviceChargeMinor,
      taxMinor: c.taxMinor,
      tipMinor: c.tipMinor,
      refundedMinor: c.refundedMinor,
      taxes: [...byRate.entries()]
        .sort(([a], [b]) => a - b)
        .map(([rateBps, v]) => {
          const gross = Math.round(v.base * factor);
          const tax = Math.round(v.tax * factor);
          return { rateBps, baseMinor: gross - tax, taxMinor: tax };
        }),
      lines: c.items.map((i) => ({
        id: i.id,
        orderId: i.orderItem.order.id,
        orderNumber: i.orderItem.order.orderNumber,
        name: i.orderItem.variantName
          ? `${i.orderItem.productName} (${i.orderItem.variantName})`
          : i.orderItem.productName,
        quantity: i.orderItem.quantity,
        added: i.orderItem.modifiers.filter((m) => m.action === 'add').map((m) => m.name),
        removed: i.orderItem.modifiers.filter((m) => m.action === 'remove').map((m) => m.name),
        amountMinor: i.amountMinor,
        taxMinor: i.taxMinor,
        taxRateBps: i.orderItem.taxRateBps,
        isVoided: i.isVoided,
        itemStatus: i.orderItem.status,
      })),
      adjustments: c.adjustments.map((a) => ({
        id: a.id,
        type: a.type,
        reversesId: a.reversesId,
        amountMinor: a.amountMinor,
        rateBps: a.rateBps,
        reason: a.reason,
        createdBy: name(a.createdById),
        createdAt: a.createdAt.toISOString(),
      })),
      payments: c.payments.map((p): PaymentView => {
        const m = (p.metadata ?? {}) as PaymentMeta;
        return {
          id: p.id,
          method: p.method,
          status: p.status,
          provider: p.provider,
          amountMinor: p.amountMinor,
          tipMinor: p.tipMinor,
          refundedMinor: p.refundedMinor,
          tenderedMinor: m.tenderedMinor ?? null,
          changeMinor: m.changeMinor ?? null,
          reference: m.reference ?? null,
          collectedBy: name(p.collectedById),
          collectedAt: p.collectedAt?.toISOString() ?? null,
          refunds: p.refunds.map((r) => ({
            id: r.id,
            amountMinor: r.amountMinor,
            reason: r.reason,
            status: r.status,
            requestedBy: name(r.requestedById),
            createdAt: r.createdAt.toISOString(),
          })),
        };
      }),
    };
  }
}
