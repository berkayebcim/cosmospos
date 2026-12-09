import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { z } from 'zod';
import type {
  ExpenseCategory,
  ExpenseList,
  ExpenseView,
  FinancialReport,
  ReportBucket,
} from '@cosmospos/types';
import type {
  expenseCreateSchema,
  expenseListQuerySchema,
  reportQuerySchema,
} from '@cosmospos/validation';
import { AuditService } from '../audit/audit.service.js';
import {
  assertBranchAccess,
  assertCan,
  branchesWith,
  tenantOf,
  type AuthContext,
} from '../auth/auth-context.js';
import type { RequestMeta } from '../common/request-meta.js';
import { Prisma } from '../generated/prisma/client.js';
import { DEFAULT_TIME_ZONE, dayRange, localDay } from '../pos/day-range.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import { bucketStarts, type Granularity } from './buckets.js';

type Scope = { branchIds: string[] | 'all'; timezone: string };
const n = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const LIVE_ORDER = Prisma.sql`o.status NOT IN ('cancelled', 'rejected', 'draft')`;

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Branches the user may report on, and the business time zone to bucket by. */
  private async scope(
    tx: Tx,
    auth: AuthContext,
    tenantId: string,
    branchId?: string,
  ): Promise<Scope> {
    if (branchId) {
      assertBranchAccess(auth, branchId);
      assertCan(auth, 'report.financial', branchId);
      const b = await tx.branch.findFirst({
        where: { id: branchId, tenantId, deletedAt: null },
        select: { timezone: true },
      });
      if (!b) throw new NotFoundException('Şube bulunamadı.');
      return { branchIds: [branchId], timezone: b.timezone };
    }
    const allowed = branchesWith(auth, 'report.financial');
    if (allowed !== 'all' && allowed.length === 0) {
      throw new ForbiddenException('Bu işlem için yetkiniz yok.');
    }
    const first = await tx.branch.findFirst({
      where: { tenantId, deletedAt: null, ...(allowed === 'all' ? {} : { id: { in: allowed } }) },
      orderBy: { createdAt: 'asc' },
      select: { timezone: true },
    });
    return { branchIds: allowed, timezone: first?.timezone ?? 'Europe/Istanbul' };
  }

  private branchSql(alias: string, scope: Scope) {
    return scope.branchIds === 'all'
      ? Prisma.empty
      : Prisma.sql`AND ${Prisma.raw(alias)}.branch_id = ANY(${scope.branchIds}::uuid[])`;
  }

  // --- financial report ----------------------------------------------------------------

  async report(auth: AuthContext, q: z.infer<typeof reportQuerySchema>): Promise<FinancialReport> {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const scope = await this.scope(tx, auth, tenantId, q.branchId);
      const tz = scope.timezone;
      const start = new Date(dayRange(q.from, tz).start);
      const end = new Date(dayRange(q.to, tz).end);
      const g: Granularity = q.granularity;
      const bucket = (col: string) =>
        Prisma.sql`to_char(date_trunc(${g}, ${Prisma.raw(col)} AT TIME ZONE ${tz}), 'YYYY-MM-DD')`;
      const bp = this.branchSql('p', scope);
      const bo = this.branchSql('o', scope);
      const bm = this.branchSql('m', scope);
      const be = this.branchSql('e', scope);

      const payments = await tx.$queryRaw<
        { b: string; method: string; amount: bigint; tip: bigint; cnt: bigint }[]
      >`
        SELECT ${bucket('p.collected_at')} AS b, p.method::text AS method,
               SUM(p.amount_minor) AS amount, SUM(p.tip_minor) AS tip, COUNT(*) AS cnt
        FROM payments p
        WHERE p.tenant_id = ${tenantId}::uuid
          AND p.status IN ('succeeded', 'partially_refunded', 'refunded')
          AND p.collected_at >= ${start} AND p.collected_at < ${end} ${bp}
        GROUP BY 1, 2`;
      const refunds = await tx.$queryRaw<{ b: string; amount: bigint }[]>`
        SELECT ${bucket('r.created_at')} AS b, SUM(r.amount_minor) AS amount
        FROM refunds r JOIN payments p ON p.id = r.payment_id
        WHERE r.tenant_id = ${tenantId}::uuid AND r.status = 'succeeded'
          AND r.created_at >= ${start} AND r.created_at < ${end} ${bp}
        GROUP BY 1`;
      const stock = await tx.$queryRaw<{ b: string; type: string; cost: Prisma.Decimal }[]>`
        SELECT ${bucket('m.created_at')} AS b, m.type::text AS type,
               SUM(m.quantity * COALESCE(m.unit_cost_minor, 0)) AS cost
        FROM stock_movements m
        WHERE m.tenant_id = ${tenantId}::uuid
          AND m.type IN ('purchase_in', 'waste', 'sale_out', 'sale_reversal')
          AND m.created_at >= ${start} AND m.created_at < ${end} ${bm}
        GROUP BY 1, 2`;
      const expenses = await tx.$queryRaw<{ b: string; category: string; amount: bigint }[]>`
        SELECT to_char(date_trunc(${g}, e.incurred_on::timestamp), 'YYYY-MM-DD') AS b,
               e.category::text AS category, SUM(e.amount_minor) AS amount
        FROM expenses e
        WHERE e.tenant_id = ${tenantId}::uuid AND e.voided_at IS NULL
          AND e.incurred_on >= ${q.from}::date AND e.incurred_on <= ${q.to}::date ${be}
        GROUP BY 1, 2`;
      const orders = await tx.$queryRaw<
        { b: string; source: string; live: boolean; cnt: bigint; amount: bigint; tax: bigint }[]
      >`
        SELECT ${bucket('o.created_at')} AS b, o.source::text AS source,
               (${LIVE_ORDER}) AS live, COUNT(*) AS cnt,
               SUM(o.total_minor) AS amount, SUM(o.tax_minor) AS tax
        FROM orders o
        WHERE o.tenant_id = ${tenantId}::uuid AND o.status <> 'draft'
          AND o.created_at >= ${start} AND o.created_at < ${end} ${bo}
        GROUP BY 1, 2, 3`;
      const hours = await tx.$queryRaw<{ h: number; cnt: bigint }[]>`
        SELECT EXTRACT(HOUR FROM o.created_at AT TIME ZONE ${tz})::int AS h, COUNT(*) AS cnt
        FROM orders o
        WHERE o.tenant_id = ${tenantId}::uuid AND ${LIVE_ORDER}
          AND o.created_at >= ${start} AND o.created_at < ${end} ${bo}
        GROUP BY 1`;
      const top = await tx.$queryRaw<{ name: string; qty: bigint; amount: bigint }[]>`
        SELECT i.product_name AS name, SUM(i.quantity) AS qty, SUM(i.line_total_minor) AS amount
        FROM order_items i JOIN orders o ON o.id = i.order_id
        WHERE o.tenant_id = ${tenantId}::uuid AND ${LIVE_ORDER}
          AND i.status NOT IN ('cancelled', 'rejected')
          AND o.created_at >= ${start} AND o.created_at < ${end} ${bo}
        GROUP BY 1 ORDER BY 3 DESC, 2 DESC LIMIT 10`;
      // Staff performance: orders entered (waiter / till) and table service delivered.
      const staffOrders = await tx.$queryRaw<{ uid: string; cnt: bigint; amount: bigint }[]>`
        SELECT o.created_by_user_id::text AS uid, COUNT(*) AS cnt, SUM(o.total_minor) AS amount
        FROM orders o
        WHERE o.tenant_id = ${tenantId}::uuid AND ${LIVE_ORDER} AND o.created_by_user_id IS NOT NULL
          AND o.created_at >= ${start} AND o.created_at < ${end} ${bo}
        GROUP BY 1`;
      const staffServed = await tx.$queryRaw<{ uid: string; cnt: bigint; secs: number | null }[]>`
        SELECT d.served_by_id::text AS uid, COUNT(*) AS cnt,
               AVG(EXTRACT(EPOCH FROM (d.served_at - d.ready_at)))::float8 AS secs
        FROM service_deliveries d
        WHERE d.tenant_id = ${tenantId}::uuid AND d.served_by_id IS NOT NULL AND d.served_at IS NOT NULL
          AND d.served_at >= ${start} AND d.served_at < ${end} ${this.branchSql('d', scope)}
        GROUP BY 1`;
      const staffIds = [...new Set([...staffOrders, ...staffServed].map((r) => r.uid))];
      const staffUsers = staffIds.length
        ? await tx.user.findMany({
            where: { id: { in: staffIds } },
            select: { id: true, fullName: true },
          })
        : [];
      const discounts = await tx.$queryRaw<{ type: string; amount: bigint }[]>`
        SELECT a.type::text AS type, SUM(a.amount_minor) AS amount
        FROM check_adjustments a JOIN checks c ON c.id = a.check_id
        WHERE a.tenant_id = ${tenantId}::uuid AND a.type IN ('discount', 'discount_reversal')
          AND a.created_at >= ${start} AND a.created_at < ${end} ${this.branchSql('c', scope)}
        GROUP BY 1`;

      // Buckets (every period, even empty ones).
      const series = new Map<string, ReportBucket>(
        bucketStarts(q.from, q.to, g).map((s) => [
          s,
          {
            start: s,
            incomeMinor: 0,
            purchaseMinor: 0,
            expenseMinor: 0,
            profitMinor: 0,
            orders: 0,
          },
        ]),
      );
      const at = (b: string) => series.get(b);
      for (const p of payments) {
        const s = at(p.b);
        if (s) s.incomeMinor += n(p.amount);
      }
      for (const r of refunds) {
        const s = at(r.b);
        if (s) s.incomeMinor -= n(r.amount);
      }
      for (const m of stock) {
        const s = at(m.b);
        if (s && m.type === 'purchase_in') s.purchaseMinor += Math.round(n(m.cost));
      }
      for (const e of expenses) {
        const s = at(e.b);
        if (s) s.expenseMinor += n(e.amount);
      }
      for (const o of orders) {
        const s = at(o.b);
        if (s && o.live) s.orders += n(o.cnt);
      }
      for (const s of series.values())
        s.profitMinor = s.incomeMinor - s.purchaseMinor - s.expenseMinor;

      const gross = payments.reduce((t, p) => t + n(p.amount), 0);
      const refund = refunds.reduce((t, r) => t + n(r.amount), 0);
      const costOf = (type: string) =>
        stock.filter((m) => m.type === type).reduce((t, m) => t + n(m.cost), 0);
      const purchase = Math.round(costOf('purchase_in'));
      const operating = expenses.reduce((t, e) => t + n(e.amount), 0);
      const byCategory = new Map<string, number>();
      for (const e of expenses)
        byCategory.set(e.category, (byCategory.get(e.category) ?? 0) + n(e.amount));
      const liveOrders = orders.filter((o) => o.live);
      const orderCount = liveOrders.reduce((t, o) => t + n(o.cnt), 0);
      const orderAmount = liveOrders.reduce((t, o) => t + n(o.amount), 0);
      const byMethod = new Map<string, { amountMinor: number; count: number }>();
      for (const p of payments) {
        const cur = byMethod.get(p.method) ?? { amountMinor: 0, count: 0 };
        byMethod.set(p.method, {
          amountMinor: cur.amountMinor + n(p.amount),
          count: cur.count + n(p.cnt),
        });
      }
      const bySource = new Map<string, { orders: number; amountMinor: number }>();
      for (const o of liveOrders) {
        const cur = bySource.get(o.source) ?? { orders: 0, amountMinor: 0 };
        bySource.set(o.source, {
          orders: cur.orders + n(o.cnt),
          amountMinor: cur.amountMinor + n(o.amount),
        });
      }
      const disc = (t: string) => n(discounts.find((d) => d.type === t)?.amount);

      return {
        range: { from: q.from, to: q.to, timezone: tz, granularity: g },
        income: {
          grossMinor: gross,
          refundMinor: refund,
          netMinor: gross - refund,
          tipMinor: payments.reduce((t, p) => t + n(p.tip), 0),
          taxMinor: liveOrders.reduce((t, o) => t + n(o.tax), 0),
          discountMinor: disc('discount') - disc('discount_reversal'),
        },
        expenses: {
          purchaseMinor: purchase,
          operatingMinor: operating,
          byCategory: [...byCategory.entries()]
            .map(([category, amountMinor]) => ({
              category: category as ExpenseCategory,
              amountMinor,
            }))
            .sort((a, b) => b.amountMinor - a.amountMinor),
          wasteMinor: Math.round(-costOf('waste')),
        },
        profitMinor: gross - refund - purchase - operating,
        foodCostMinor: Math.round(-(costOf('sale_out') + costOf('sale_reversal'))),
        orders: {
          count: orderCount,
          cancelled: orders.filter((o) => !o.live).reduce((t, o) => t + n(o.cnt), 0),
          averageTicketMinor: orderCount ? Math.round(orderAmount / orderCount) : 0,
        },
        series: [...series.values()],
        byMethod: [...byMethod.entries()]
          .map(([method, v]) => ({ method, ...v }))
          .sort((a, b) => b.amountMinor - a.amountMinor),
        bySource: [...bySource.entries()]
          .map(([source, v]) => ({ source, ...v }))
          .sort((a, b) => b.amountMinor - a.amountMinor),
        byStaff: staffIds
          .map((uid) => {
            const o = staffOrders.find((x) => x.uid === uid);
            const d = staffServed.find((x) => x.uid === uid);
            const orders = n(o?.cnt);
            const amount = n(o?.amount);
            return {
              userId: uid,
              name: staffUsers.find((u) => u.id === uid)?.fullName ?? 'Silinmiş kullanıcı',
              orders,
              amountMinor: amount,
              averageMinor: orders ? Math.round(amount / orders) : 0,
              served: n(d?.cnt),
              avgServeSeconds: typeof d?.secs !== 'number' ? null : Math.round(d.secs),
            };
          })
          .sort((a, b) => b.amountMinor - a.amountMinor || b.served - a.served),
        topProducts: top.map((t) => ({
          name: t.name,
          quantity: n(t.qty),
          amountMinor: n(t.amount),
        })),
        byHour: Array.from({ length: 24 }, (_, h) => ({
          hour: h,
          orders: n(hours.find((x) => x.h === h)?.cnt),
        })),
      };
    });
  }

  // --- expenses --------------------------------------------------------------------------

  async expenses(
    auth: AuthContext,
    q: z.infer<typeof expenseListQuerySchema>,
  ): Promise<ExpenseList> {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const scope = await this.scope(tx, auth, tenantId, q.branchId);
      const rows = await tx.expense.findMany({
        where: {
          tenantId,
          incurredOn: { gte: new Date(`${q.from}T00:00:00Z`), lte: new Date(`${q.to}T00:00:00Z`) },
          ...(scope.branchIds === 'all' ? {} : { branchId: { in: scope.branchIds } }),
          ...(q.category ? { category: q.category } : {}),
          ...(q.includeVoided ? {} : { voidedAt: null }),
        },
        orderBy: [{ incurredOn: 'desc' }, { createdAt: 'desc' }],
        take: 500,
        include: {
          branch: { select: { id: true, name: true } },
          supplier: { select: { id: true, name: true } },
        },
      });
      const userIds = [
        ...new Set(
          rows.flatMap((r) => [r.createdById, r.voidedById]).filter((x): x is string => !!x),
        ),
      ];
      const users = userIds.length
        ? await tx.user.findMany({
            where: { id: { in: userIds } },
            select: { id: true, fullName: true },
          })
        : [];
      const name = (id: string | null) => users.find((u) => u.id === id)?.fullName ?? null;
      const items: ExpenseView[] = rows.map((r) => ({
        id: r.id,
        branch: r.branch,
        category: r.category,
        description: r.description,
        amountMinor: r.amountMinor,
        incurredOn: r.incurredOn.toISOString().slice(0, 10),
        supplier: r.supplier,
        reference: r.reference,
        createdBy: name(r.createdById),
        createdAt: r.createdAt.toISOString(),
        voided: r.voidedAt
          ? { at: r.voidedAt.toISOString(), by: name(r.voidedById), reason: r.voidReason! }
          : null,
      }));
      const live = items.filter((i) => !i.voided);
      const byCategory = new Map<ExpenseCategory, number>();
      for (const i of live)
        byCategory.set(i.category, (byCategory.get(i.category) ?? 0) + i.amountMinor);
      return {
        items,
        totalMinor: live.reduce((t, i) => t + i.amountMinor, 0),
        byCategory: [...byCategory.entries()]
          .map(([category, amountMinor]) => ({ category, amountMinor }))
          .sort((a, b) => b.amountMinor - a.amountMinor),
      };
    });
  }

  async createExpense(
    auth: AuthContext,
    input: z.infer<typeof expenseCreateSchema>,
    meta: RequestMeta,
  ): Promise<ExpenseView> {
    if (input.branchId) {
      assertBranchAccess(auth, input.branchId);
      assertCan(auth, 'expense.manage', input.branchId);
    } else {
      assertCan(auth, 'expense.manage', null);
    }
    const tenantId = tenantOf(auth);
    const id = await this.prisma.withTenant(tenantId, async (tx) => {
      let timeZone = DEFAULT_TIME_ZONE;
      if (input.branchId) {
        const b = await tx.branch.findFirst({
          where: { id: input.branchId, tenantId, deletedAt: null },
        });
        if (!b) throw new NotFoundException('Şube bulunamadı.');
        timeZone = b.timezone;
      }
      if (input.supplierId) {
        const s = await tx.supplier.findFirst({ where: { id: input.supplierId, tenantId } });
        if (!s) throw new BadRequestException('Tedarikçi bulunamadı.');
      }
      const today = localDay(timeZone);
      if (input.incurredOn > today)
        throw new BadRequestException('Gelecek tarihli gider girilemez.');
      const e = await tx.expense.create({
        data: {
          tenantId,
          branchId: input.branchId,
          category: input.category,
          description: input.description,
          amountMinor: input.amountMinor,
          incurredOn: new Date(`${input.incurredOn}T00:00:00Z`),
          supplierId: input.supplierId,
          reference: input.reference,
          createdById: auth.userId,
        },
      });
      await this.audit.record(tx, {
        tenantId,
        branchId: input.branchId,
        actorUserId: auth.userId,
        action: 'expense.created',
        entityType: 'expense',
        entityId: e.id,
        after: { category: e.category, amountMinor: e.amountMinor, incurredOn: input.incurredOn },
        meta,
      });
      return e.id;
    });
    return this.one(auth, id);
  }

  async voidExpense(
    auth: AuthContext,
    id: string,
    reason: string,
    meta: RequestMeta,
  ): Promise<ExpenseView> {
    const tenantId = tenantOf(auth);
    await this.prisma.withTenant(tenantId, async (tx) => {
      await tx.$queryRaw`SELECT id FROM expenses WHERE id = ${id}::uuid FOR UPDATE`;
      const e = await tx.expense.findFirst({ where: { id, tenantId } });
      if (!e) throw new NotFoundException('Gider bulunamadı.');
      if (e.branchId) {
        assertBranchAccess(auth, e.branchId);
        assertCan(auth, 'expense.manage', e.branchId);
      } else {
        assertCan(auth, 'expense.manage', null);
      }
      if (e.voidedAt) throw new ConflictException('Bu gider zaten iptal edilmiş.');
      await tx.expense.update({
        where: { id },
        data: { voidedAt: new Date(), voidedById: auth.userId, voidReason: reason },
      });
      await this.audit.record(tx, {
        tenantId,
        branchId: e.branchId,
        actorUserId: auth.userId,
        action: 'expense.voided',
        entityType: 'expense',
        entityId: id,
        before: { amountMinor: e.amountMinor },
        after: { reason },
        meta,
      });
    });
    return this.one(auth, id);
  }

  private async one(auth: AuthContext, id: string): Promise<ExpenseView> {
    const tenantId = tenantOf(auth);
    const e = await this.prisma.withTenant(tenantId, (tx) =>
      tx.expense.findFirstOrThrow({ where: { id }, select: { incurredOn: true, branchId: true } }),
    );
    const d = e.incurredOn.toISOString().slice(0, 10);
    const list = await this.expenses(auth, {
      from: d,
      to: d,
      branchId: e.branchId ?? undefined,
      includeVoided: true,
    });
    return list.items.find((i) => i.id === id)!;
  }
}
