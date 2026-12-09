import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { z } from 'zod';
import type {
  InvoiceView,
  PlanChangeRequestView,
  PlanView,
  PlatformBillingSummary,
  PlatformSubscriptionDetail,
  PlatformSubscriptionRow,
  SubscriptionStatus,
  SubscriptionView,
  TenantSubscriptionOverview,
} from '@cosmospos/types';
import type {
  invoiceCreateSchema,
  invoicePaidSchema,
  planChangeRequestSchema,
  planUpdateSchema,
  platformSubscriptionQuerySchema,
  platformSubscriptionUpdateSchema,
} from '@cosmospos/validation';
import { AuditService } from '../audit/audit.service.js';
import { assertCan, tenantOf, type AuthContext } from '../auth/auth-context.js';
import type { RequestMeta } from '../common/request-meta.js';
import { API_ENV, type ApiEnv } from '../config/env.js';
import { Prisma } from '../generated/prisma/client.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import { EntitlementsService } from '../tenancy/entitlements.service.js';
import { localDay } from '../pos/day-range.js';

/** Days a past_due subscription keeps working before it expires. */
export const GRACE_DAYS = 7;
const DAY = 86_400_000;
const SWEEP_EVERY_MS = 10 * 60_000;

const SUB_INCLUDE = { plan: { select: { id: true, code: true, name: true } } } as const;
type SubRow = Prisma.SubscriptionGetPayload<{ include: typeof SUB_INCLUDE }>;
const REQ_INCLUDE = { plan: { select: { id: true, code: true, name: true } } } as const;
type ReqRow = Prisma.PlanChangeRequestGetPayload<{ include: typeof REQ_INCLUDE }>;

const iso = (d: Date | null) => (d ? d.toISOString() : null);

function subView(s: SubRow): SubscriptionView {
  return {
    id: s.id,
    status: s.status,
    billingCycle: s.billingCycle,
    plan: s.plan,
    trialEndsAt: iso(s.trialEndsAt),
    currentPeriodStart: s.currentPeriodStart.toISOString(),
    currentPeriodEnd: s.currentPeriodEnd.toISOString(),
    cancelAtPeriodEnd: s.cancelAtPeriodEnd,
    canceledAt: iso(s.canceledAt),
    featureOverrides: (s.featureOverrides ?? {}) as SubscriptionView['featureOverrides'],
  };
}

function invoiceView(i: Prisma.SubscriptionInvoiceGetPayload<object>): InvoiceView {
  return {
    id: i.id,
    number: i.number,
    status: i.status,
    periodStart: i.periodStart.toISOString(),
    periodEnd: i.periodEnd.toISOString(),
    subtotalMinor: i.subtotalMinor,
    taxMinor: i.taxMinor,
    totalMinor: i.totalMinor,
    currency: i.currency,
    dueAt: iso(i.dueAt),
    paidAt: iso(i.paidAt),
    paymentMethod: i.paymentMethod,
    providerReference: i.providerReference,
    note: i.note,
    createdAt: i.createdAt.toISOString(),
  };
}

/** Monthly-equivalent price of an active subscription. */
function mrrOf(s: {
  status: string;
  billingCycle: string;
  plan: { priceMonthlyMinor: number; priceYearlyMinor: number };
}) {
  if (s.status !== 'active') return 0;
  return s.billingCycle === 'yearly'
    ? Math.round(s.plan.priceYearlyMinor / 12)
    : s.plan.priceMonthlyMinor;
}

@Injectable()
export class SubscriptionsService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(SubscriptionsService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly entitlements: EntitlementsService,
    private readonly notifications: NotificationsService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  onModuleInit() {
    if (this.env.NODE_ENV === 'test') return;
    const run = () =>
      this.sweep(new Date()).catch((err: unknown) =>
        this.log.error('Abonelik taraması başarısız', err as Error),
      );
    this.timer = setInterval(run, SWEEP_EVERY_MS);
    this.timer.unref();
    void run();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  // --- shared readers --------------------------------------------------------------------

  private async names(tx: Tx, ids: (string | null)[]) {
    const unique = [...new Set(ids.filter((x): x is string => !!x))];
    if (!unique.length) return new Map<string, string>();
    const users = await tx.user.findMany({
      where: { id: { in: unique } },
      select: { id: true, fullName: true },
    });
    return new Map(users.map((u) => [u.id, u.fullName]));
  }

  private async requestViews(tx: Tx, rows: ReqRow[]): Promise<PlanChangeRequestView[]> {
    const names = await this.names(
      tx,
      rows.map((r) => r.requestedById),
    );
    return rows.map((r) => ({
      id: r.id,
      plan: r.plan,
      billingCycle: r.billingCycle,
      note: r.note,
      status: r.status,
      requestedBy: names.get(r.requestedById) ?? null,
      createdAt: r.createdAt.toISOString(),
      decidedAt: iso(r.decidedAt),
      decisionNote: r.decisionNote,
    }));
  }

  private async planViews(
    tx: Tx,
    where: Prisma.PlanWhereInput,
    withCounts = false,
  ): Promise<PlanView[]> {
    const plans = await tx.plan.findMany({
      where,
      orderBy: { sortOrder: 'asc' },
      include: {
        features: { orderBy: { key: 'asc' } },
        ...(withCounts ? { _count: { select: { subscriptions: true } } } : {}),
      },
    });
    return plans.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      description: p.description,
      priceMonthlyMinor: p.priceMonthlyMinor,
      priceYearlyMinor: p.priceYearlyMinor,
      currency: p.currency,
      trialDays: p.trialDays,
      isActive: p.isActive,
      isPublic: p.isPublic,
      features: p.features.map((f) => ({
        key: f.key,
        enabled: f.enabled,
        limitValue: f.limitValue,
        textValue: f.textValue,
      })),
      ...(withCounts
        ? {
            subscriptionCount: (p as unknown as { _count: { subscriptions: number } })._count
              .subscriptions,
          }
        : {}),
    }));
  }

  private latest(tx: Tx, tenantId: string) {
    return tx.subscription.findFirst({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
      include: SUB_INCLUDE,
    });
  }

  private async ownersOf(tx: Tx, tenantId: string) {
    return this.notifications.tenantUsersWith(tx, tenantId, 'subscription.manage');
  }

  // --- restaurant side -------------------------------------------------------------------

  async overview(auth: AuthContext): Promise<TenantSubscriptionOverview> {
    assertCan(auth, 'subscription.view', null);
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const sub = await this.latest(tx, tenantId);
      const ent = await this.entitlements.resolve(tx, tenantId);
      const [branches, users, tables, invoices, requests, plans] = await Promise.all([
        tx.branch.count({ where: { tenantId, deletedAt: null } }),
        tx.user.count({ where: { tenantId, deletedAt: null } }),
        tx.diningTable.count({ where: { tenantId } }),
        tx.subscriptionInvoice.findMany({
          where: { tenantId },
          orderBy: { createdAt: 'desc' },
          take: 24,
        }),
        tx.planChangeRequest.findMany({
          where: { tenantId },
          orderBy: { createdAt: 'desc' },
          take: 10,
          include: REQ_INCLUDE,
        }),
        this.planViews(tx, {
          isActive: true,
          OR: [{ isPublic: true }, ...(sub ? [{ id: sub.planId }] : [])],
        }),
      ]);
      return {
        subscription: sub ? subView(sub) : null,
        modules: ent.modules,
        usage: {
          branches: { used: branches, limit: ent.limits['limit.branches'] },
          users: { used: users, limit: ent.limits['limit.users'] },
          tables: { used: tables, limit: ent.limits['limit.tables'] },
        },
        plans,
        invoices: invoices.filter((i) => i.status !== 'draft').map(invoiceView),
        requests: await this.requestViews(tx, requests),
      };
    });
  }

  async requestChange(
    auth: AuthContext,
    input: z.infer<typeof planChangeRequestSchema>,
    meta: RequestMeta,
  ): Promise<TenantSubscriptionOverview> {
    assertCan(auth, 'subscription.manage', null);
    const tenantId = tenantOf(auth);
    await this.prisma.withTenant(tenantId, async (tx) => {
      const sub = await this.latest(tx, tenantId);
      if (!sub) throw new BadRequestException('Abonelik bulunamadı.');
      const plan = await tx.plan.findFirst({
        where: { id: input.planId, isActive: true, isPublic: true },
      });
      if (!plan) throw new BadRequestException('Paket bulunamadı.');
      if (plan.id === sub.planId && input.billingCycle === sub.billingCycle) {
        throw new BadRequestException('Zaten bu paketi ve ödeme dönemini kullanıyorsunuz.');
      }
      const pending = await tx.planChangeRequest.findFirst({
        where: { tenantId, status: 'pending' },
      });
      if (pending) throw new ConflictException('Bekleyen bir paket değişikliği talebiniz var.');
      const req = await tx.planChangeRequest.create({
        data: {
          tenantId,
          subscriptionId: sub.id,
          planId: plan.id,
          billingCycle: input.billingCycle,
          note: input.note,
          requestedById: auth.userId,
        },
      });
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'subscription.change_requested',
        entityType: 'plan_change_request',
        entityId: req.id,
        before: { plan: sub.plan.code, billingCycle: sub.billingCycle },
        after: { plan: plan.code, billingCycle: input.billingCycle },
        meta,
      });
    });
    return this.overview(auth);
  }

  async cancelRequest(
    auth: AuthContext,
    id: string,
    meta: RequestMeta,
  ): Promise<TenantSubscriptionOverview> {
    assertCan(auth, 'subscription.manage', null);
    const tenantId = tenantOf(auth);
    await this.prisma.withTenant(tenantId, async (tx) => {
      const req = await tx.planChangeRequest.findFirst({ where: { id, tenantId } });
      if (!req) throw new NotFoundException('Talep bulunamadı.');
      if (req.status !== 'pending') throw new ConflictException('Bu talep artık beklemede değil.');
      await tx.planChangeRequest.update({
        where: { id },
        data: { status: 'cancelled', decidedAt: new Date(), decidedById: auth.userId },
      });
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'subscription.change_cancelled',
        entityType: 'plan_change_request',
        entityId: id,
        meta,
      });
    });
    return this.overview(auth);
  }

  async setCancelAtPeriodEnd(
    auth: AuthContext,
    cancelAtPeriodEnd: boolean,
    meta: RequestMeta,
  ): Promise<TenantSubscriptionOverview> {
    assertCan(auth, 'subscription.manage', null);
    const tenantId = tenantOf(auth);
    await this.prisma.withTenant(tenantId, async (tx) => {
      const sub = await this.latest(tx, tenantId);
      if (!sub || !['trialing', 'active', 'past_due'].includes(sub.status)) {
        throw new ConflictException('Aktif bir abonelik yok.');
      }
      if (sub.cancelAtPeriodEnd === cancelAtPeriodEnd) return;
      await tx.subscription.update({ where: { id: sub.id }, data: { cancelAtPeriodEnd } });
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: cancelAtPeriodEnd
          ? 'subscription.cancel_scheduled'
          : 'subscription.cancel_withdrawn',
        entityType: 'subscription',
        entityId: sub.id,
        after: { cancelAtPeriodEnd, periodEnd: sub.currentPeriodEnd.toISOString() },
        meta,
      });
    });
    this.entitlements.invalidate(tenantId);
    return this.overview(auth);
  }

  // --- platform side ---------------------------------------------------------------------

  async summary(): Promise<PlatformBillingSummary> {
    return this.prisma.withSystem(async (tx) => {
      const subs = await tx.$queryRaw<
        {
          status: SubscriptionStatus;
          billing_cycle: string;
          code: string;
          name: string;
          pm: number;
          py: number;
        }[]
      >`
        SELECT DISTINCT ON (s.tenant_id) s.status::text AS status, s.billing_cycle::text AS billing_cycle,
               p.code, p.name, p.price_monthly_minor AS pm, p.price_yearly_minor AS py
        FROM subscriptions s
        JOIN plans p ON p.id = s.plan_id
        JOIN tenants t ON t.id = s.tenant_id
        WHERE t.deleted_at IS NULL AND t.is_demo = false
        ORDER BY s.tenant_id, s.created_at DESC`;
      const byStatus: PlatformBillingSummary['byStatus'] = {
        trialing: 0,
        active: 0,
        past_due: 0,
        canceled: 0,
        expired: 0,
      };
      const byPlan = new Map<
        string,
        { code: string; name: string; count: number; mrrMinor: number }
      >();
      let mrr = 0;
      for (const s of subs) {
        byStatus[s.status] += 1;
        const m = mrrOf({
          status: s.status,
          billingCycle: s.billing_cycle,
          plan: { priceMonthlyMinor: s.pm, priceYearlyMinor: s.py },
        });
        mrr += m;
        const cur = byPlan.get(s.code) ?? { code: s.code, name: s.name, count: 0, mrrMinor: 0 };
        cur.count += 1;
        cur.mrrMinor += m;
        byPlan.set(s.code, cur);
      }
      const [pending, open, paid] = await Promise.all([
        tx.planChangeRequest.count({ where: { status: 'pending' } }),
        tx.subscriptionInvoice.aggregate({
          where: { status: 'open' },
          _count: true,
          _sum: { totalMinor: true },
        }),
        tx.subscriptionInvoice.aggregate({
          where: { status: 'paid', paidAt: { gte: new Date(Date.now() - 30 * DAY) } },
          _sum: { totalMinor: true },
        }),
      ]);
      return {
        mrrMinor: mrr,
        arrMinor: mrr * 12,
        byStatus,
        byPlan: [...byPlan.values()].sort((a, b) => b.count - a.count),
        pendingRequests: pending,
        openInvoices: { count: open._count, totalMinor: open._sum.totalMinor ?? 0 },
        paidLast30DaysMinor: paid._sum.totalMinor ?? 0,
      };
    });
  }

  async list(
    q: z.infer<typeof platformSubscriptionQuerySchema>,
  ): Promise<PlatformSubscriptionRow[]> {
    return this.prisma.withSystem(async (tx) => {
      const tenants = await tx.tenant.findMany({
        where: {
          deletedAt: null,
          ...(q.search
            ? {
                OR: [
                  { name: { contains: q.search, mode: 'insensitive' } },
                  { slug: { contains: q.search, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 500,
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          isDemo: true,
          subscriptions: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            include: {
              plan: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                  priceMonthlyMinor: true,
                  priceYearlyMinor: true,
                },
              },
            },
          },
          planChangeRequests: { where: { status: 'pending' }, include: REQ_INCLUDE, take: 1 },
          _count: { select: { subscriptionInvoices: { where: { status: 'open' } } } },
        },
      });
      const rows: PlatformSubscriptionRow[] = [];
      for (const t of tenants) {
        const s = t.subscriptions[0];
        if (!s) continue;
        if (q.status && s.status !== q.status) continue;
        const pending = t.planChangeRequests[0] ?? null;
        if (q.pending && !pending) continue;
        rows.push({
          tenant: { id: t.id, name: t.name, slug: t.slug, status: t.status, isDemo: t.isDemo },
          subscription: subView({
            ...s,
            plan: { id: s.plan.id, code: s.plan.code, name: s.plan.name },
          }),
          pendingRequest: pending ? (await this.requestViews(tx, [pending]))[0]! : null,
          openInvoices: t._count.subscriptionInvoices,
          mrrMinor: mrrOf(s),
        });
      }
      // Pending requests first, then by status urgency.
      const rank: Record<string, number> = {
        past_due: 0,
        trialing: 1,
        active: 2,
        expired: 3,
        canceled: 4,
      };
      return rows.sort(
        (a, b) =>
          Number(!!b.pendingRequest) - Number(!!a.pendingRequest) ||
          (rank[a.subscription.status] ?? 9) - (rank[b.subscription.status] ?? 9),
      );
    });
  }

  async detail(tenantId: string): Promise<PlatformSubscriptionDetail> {
    return this.prisma.withSystem(async (tx) => {
      const t = await tx.tenant.findFirst({
        where: { id: tenantId, deletedAt: null },
        select: { id: true, name: true, slug: true, status: true, isDemo: true },
      });
      if (!t) throw new NotFoundException('Restoran bulunamadı.');
      const s = await tx.subscription.findFirst({
        where: { tenantId },
        orderBy: { createdAt: 'desc' },
        include: {
          plan: {
            select: {
              id: true,
              code: true,
              name: true,
              priceMonthlyMinor: true,
              priceYearlyMinor: true,
            },
          },
        },
      });
      if (!s) throw new NotFoundException('Abonelik bulunamadı.');
      const [invoices, requests] = await Promise.all([
        tx.subscriptionInvoice.findMany({
          where: { tenantId },
          orderBy: { createdAt: 'desc' },
          take: 50,
        }),
        tx.planChangeRequest.findMany({
          where: { tenantId },
          orderBy: { createdAt: 'desc' },
          take: 20,
          include: REQ_INCLUDE,
        }),
      ]);
      const reqViews = await this.requestViews(tx, requests);
      return {
        tenant: t,
        subscription: subView({
          ...s,
          plan: { id: s.plan.id, code: s.plan.code, name: s.plan.name },
        }),
        pendingRequest: reqViews.find((r) => r.status === 'pending') ?? null,
        openInvoices: invoices.filter((i) => i.status === 'open').length,
        mrrMinor: mrrOf(s),
        invoices: invoices.map(invoiceView),
        requests: reqViews,
      };
    });
  }

  async update(
    auth: AuthContext,
    tenantId: string,
    input: z.infer<typeof platformSubscriptionUpdateSchema>,
    meta: RequestMeta,
  ): Promise<PlatformSubscriptionDetail> {
    await this.prisma.withSystem(async (tx) => {
      const sub = await this.latest(tx, tenantId);
      if (!sub) throw new NotFoundException('Abonelik bulunamadı.');
      const data: Prisma.SubscriptionUpdateInput = {};
      if (input.planId) {
        const plan = await tx.plan.findFirst({ where: { id: input.planId, isActive: true } });
        if (!plan) throw new BadRequestException('Paket bulunamadı.');
        data.plan = { connect: { id: plan.id } };
      }
      if (input.billingCycle) data.billingCycle = input.billingCycle;
      if (input.status) {
        data.status = input.status;
        if (input.status === 'canceled') data.canceledAt = new Date();
      }
      if (input.trialEndsAt !== undefined)
        data.trialEndsAt = input.trialEndsAt ? new Date(input.trialEndsAt) : null;
      if (input.currentPeriodEnd) {
        const end = new Date(input.currentPeriodEnd);
        if (end <= sub.currentPeriodStart)
          throw new BadRequestException('Dönem sonu, dönem başlangıcından sonra olmalı.');
        data.currentPeriodEnd = end;
      }
      if (input.cancelAtPeriodEnd !== undefined) data.cancelAtPeriodEnd = input.cancelAtPeriodEnd;
      if (input.featureOverrides) {
        const merged: Record<string, unknown> = {
          ...((sub.featureOverrides ?? {}) as Record<string, unknown>),
        };
        for (const [k, v] of Object.entries(input.featureOverrides)) {
          // null removes the override (back to the plan's value).
          if (v === null) delete merged[k];
          else merged[k] = v;
        }
        data.featureOverrides = merged as Prisma.InputJsonValue;
      }
      if (input.status === 'trialing' && !(input.trialEndsAt ?? sub.trialEndsAt)) {
        throw new BadRequestException('Deneme durumu için deneme bitiş tarihi gerekir.');
      }
      await tx.subscription.update({ where: { id: sub.id }, data });
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'platform.subscription.updated',
        entityType: 'subscription',
        entityId: sub.id,
        before: {
          plan: sub.plan.code,
          status: sub.status,
          billingCycle: sub.billingCycle,
          currentPeriodEnd: sub.currentPeriodEnd.toISOString(),
          featureOverrides: sub.featureOverrides as Prisma.JsonObject,
        },
        after: JSON.parse(JSON.stringify(input)) as Prisma.JsonObject,
        meta,
      });
    });
    this.entitlements.invalidate(tenantId);
    return this.detail(tenantId);
  }

  async decide(
    auth: AuthContext,
    requestId: string,
    approve: boolean,
    note: string | null,
    meta: RequestMeta,
  ): Promise<PlatformSubscriptionDetail> {
    const tenantId = await this.prisma.withSystem(async (tx) => {
      await tx.$queryRaw`SELECT id FROM plan_change_requests WHERE id = ${requestId}::uuid FOR UPDATE`;
      const req = await tx.planChangeRequest.findUnique({
        where: { id: requestId },
        include: REQ_INCLUDE,
      });
      if (!req) throw new NotFoundException('Talep bulunamadı.');
      if (req.status !== 'pending') throw new ConflictException('Bu talep artık beklemede değil.');
      await tx.planChangeRequest.update({
        where: { id: requestId },
        data: {
          status: approve ? 'approved' : 'rejected',
          decidedAt: new Date(),
          decidedById: auth.userId,
          decisionNote: note,
        },
      });
      if (approve) {
        const sub = await this.latest(tx, req.tenantId);
        if (!sub) throw new ConflictException('Abonelik bulunamadı.');
        await tx.subscription.update({
          where: { id: sub.id },
          data: { planId: req.planId, billingCycle: req.billingCycle },
        });
      }
      await this.audit.record(tx, {
        tenantId: req.tenantId,
        actorUserId: auth.userId,
        action: approve
          ? 'platform.subscription.change_approved'
          : 'platform.subscription.change_rejected',
        entityType: 'plan_change_request',
        entityId: requestId,
        after: { plan: req.plan.code, billingCycle: req.billingCycle, note },
        meta,
      });
      await this.notifications.notifyUsers(tx, await this.ownersOf(tx, req.tenantId), {
        tenantId: req.tenantId,
        type: 'system',
        title: approve
          ? `Paketiniz ${req.plan.name} olarak güncellendi`
          : 'Paket değişikliği talebiniz onaylanmadı',
        body: note,
        data: { href: '/app/subscription' },
      });
      return req.tenantId;
    });
    this.entitlements.invalidate(tenantId);
    return this.detail(tenantId);
  }

  /** Plans shown on the public site (active and public). */
  publicPlans(): Promise<PlanView[]> {
    return this.prisma.withSystem((tx) => this.planViews(tx, { isActive: true, isPublic: true }));
  }

  async plans(): Promise<PlanView[]> {
    return this.prisma.withSystem((tx) => this.planViews(tx, {}, true));
  }

  async updatePlan(
    auth: AuthContext,
    planId: string,
    input: z.infer<typeof planUpdateSchema>,
    meta: RequestMeta,
  ): Promise<PlanView> {
    const view = await this.prisma.withSystem(async (tx) => {
      const plan = await tx.plan.findUnique({ where: { id: planId }, include: { features: true } });
      if (!plan) throw new NotFoundException('Paket bulunamadı.');
      const { features, ...fields } = input;
      await tx.plan.update({ where: { id: planId }, data: fields });
      for (const f of features ?? []) {
        await tx.planFeature.upsert({
          where: { planId_key: { planId, key: f.key } },
          create: { planId, key: f.key, enabled: f.enabled, limitValue: f.limitValue },
          update: { enabled: f.enabled, limitValue: f.limitValue },
        });
      }
      await this.audit.record(tx, {
        tenantId: null,
        actorUserId: auth.userId,
        action: 'platform.plan.updated',
        entityType: 'plan',
        entityId: planId,
        before: {
          priceMonthlyMinor: plan.priceMonthlyMinor,
          priceYearlyMinor: plan.priceYearlyMinor,
          trialDays: plan.trialDays,
          features: plan.features.map((f) => ({
            key: f.key,
            enabled: f.enabled,
            limitValue: f.limitValue,
          })),
        },
        after: JSON.parse(JSON.stringify(input)) as Prisma.JsonObject,
        meta,
      });
      return (await this.planViews(tx, { id: planId }, true))[0]!;
    });
    this.entitlements.invalidate();
    return view;
  }

  // --- invoices (recorded manually until a payment provider is integrated) ----------------

  async createInvoice(
    auth: AuthContext,
    tenantId: string,
    input: z.infer<typeof invoiceCreateSchema>,
    meta: RequestMeta,
  ): Promise<PlatformSubscriptionDetail> {
    await this.prisma.withSystem(async (tx) => {
      const sub = await this.latest(tx, tenantId);
      if (!sub) throw new NotFoundException('Abonelik bulunamadı.');
      const year = Number(localDay().slice(0, 4));
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('cosmospos.invoice_number'))`;
      const seq =
        (await tx.subscriptionInvoice.count({
          where: { number: { startsWith: `CSM-${year}-` } },
        })) + 1;
      const tax = Math.round((input.subtotalMinor * input.taxRatePercent) / 100);
      const inv = await tx.subscriptionInvoice.create({
        data: {
          tenantId,
          subscriptionId: sub.id,
          number: `CSM-${year}-${String(seq).padStart(6, '0')}`,
          status: 'open',
          periodStart: new Date(input.periodStart),
          periodEnd: new Date(input.periodEnd),
          subtotalMinor: input.subtotalMinor,
          taxMinor: tax,
          totalMinor: input.subtotalMinor + tax,
          dueAt: input.dueAt ? new Date(input.dueAt) : null,
          note: input.note,
          provider: 'manual',
          createdById: auth.userId,
        },
      });
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'platform.invoice.created',
        entityType: 'subscription_invoice',
        entityId: inv.id,
        after: { number: inv.number, totalMinor: inv.totalMinor },
        meta,
      });
      await this.notifications.notifyUsers(tx, await this.ownersOf(tx, tenantId), {
        tenantId,
        type: 'system',
        title: `Yeni abonelik faturası: ${inv.number}`,
        data: { href: '/app/subscription' },
      });
    });
    return this.detail(tenantId);
  }

  /**
   * Records a payment received outside the system (e.g. bank transfer). Paying an
   * invoice activates the subscription and extends it to the invoice's period end.
   */
  async markPaid(
    auth: AuthContext,
    invoiceId: string,
    input: z.infer<typeof invoicePaidSchema>,
    meta: RequestMeta,
  ): Promise<PlatformSubscriptionDetail> {
    const tenantId = await this.prisma.withSystem(async (tx) => {
      await tx.$queryRaw`SELECT id FROM subscription_invoices WHERE id = ${invoiceId}::uuid FOR UPDATE`;
      const inv = await tx.subscriptionInvoice.findUnique({ where: { id: invoiceId } });
      if (!inv) throw new NotFoundException('Fatura bulunamadı.');
      if (inv.status !== 'open')
        throw new ConflictException('Yalnızca açık faturalar ödendi olarak işaretlenebilir.');
      const paidAt = input.paidAt ? new Date(input.paidAt) : new Date();
      if (paidAt.getTime() > Date.now() + 60_000)
        throw new BadRequestException('Ödeme tarihi gelecekte olamaz.');
      await tx.subscriptionInvoice.update({
        where: { id: invoiceId },
        data: {
          status: 'paid',
          paidAt,
          paymentMethod: input.paymentMethod,
          providerReference: input.reference,
        },
      });
      const sub = await tx.subscription.findUniqueOrThrow({ where: { id: inv.subscriptionId } });
      if (sub.status !== 'canceled') {
        await tx.subscription.update({
          where: { id: sub.id },
          data: {
            status: 'active',
            trialEndsAt: sub.status === 'trialing' ? paidAt : sub.trialEndsAt,
            currentPeriodStart:
              sub.currentPeriodEnd < inv.periodEnd ? inv.periodStart : sub.currentPeriodStart,
            currentPeriodEnd:
              sub.currentPeriodEnd < inv.periodEnd ? inv.periodEnd : sub.currentPeriodEnd,
          },
        });
      }
      await this.audit.record(tx, {
        tenantId: inv.tenantId,
        actorUserId: auth.userId,
        action: 'platform.invoice.paid',
        entityType: 'subscription_invoice',
        entityId: invoiceId,
        after: {
          method: input.paymentMethod,
          reference: input.reference,
          totalMinor: inv.totalMinor,
        },
        meta,
      });
      return inv.tenantId;
    });
    this.entitlements.invalidate(tenantId);
    return this.detail(tenantId);
  }

  async voidInvoice(
    auth: AuthContext,
    invoiceId: string,
    reason: string,
    meta: RequestMeta,
  ): Promise<PlatformSubscriptionDetail> {
    const tenantId = await this.prisma.withSystem(async (tx) => {
      const inv = await tx.subscriptionInvoice.findUnique({ where: { id: invoiceId } });
      if (!inv) throw new NotFoundException('Fatura bulunamadı.');
      if (inv.status !== 'open' && inv.status !== 'draft') {
        throw new ConflictException('Yalnızca açık faturalar iptal edilebilir.');
      }
      await tx.subscriptionInvoice.update({
        where: { id: invoiceId },
        data: {
          status: 'void',
          note: [inv.note, `İptal: ${reason}`].filter(Boolean).join(' · ').slice(0, 280),
        },
      });
      await this.audit.record(tx, {
        tenantId: inv.tenantId,
        actorUserId: auth.userId,
        action: 'platform.invoice.voided',
        entityType: 'subscription_invoice',
        entityId: invoiceId,
        after: { reason },
        meta,
      });
      return inv.tenantId;
    });
    return this.detail(tenantId);
  }

  // --- lifecycle -------------------------------------------------------------------------

  /**
   * Moves subscriptions along their lifecycle at `now`:
   * trial ended → expired (no payment recorded); period ended → canceled when
   * cancellation was scheduled, otherwise past_due; past_due beyond the grace
   * period → expired. Owners are notified of each change.
   */
  async sweep(now: Date): Promise<{ changed: number }> {
    const changes = await this.prisma.withSystem(async (tx) => {
      const due = await tx.subscription.findMany({
        where: {
          OR: [
            { status: 'trialing', trialEndsAt: { lte: now } },
            { status: 'active', currentPeriodEnd: { lte: now } },
            {
              status: 'past_due',
              currentPeriodEnd: { lte: new Date(now.getTime() - GRACE_DAYS * DAY) },
            },
            {
              status: { in: ['trialing', 'active', 'past_due'] },
              cancelAtPeriodEnd: true,
              currentPeriodEnd: { lte: now },
            },
          ],
          tenant: { deletedAt: null },
        },
        select: { id: true, tenantId: true, status: true, cancelAtPeriodEnd: true },
      });
      const out: { tenantId: string; to: SubscriptionStatus }[] = [];
      for (const s of due) {
        // Each tenant's newest subscription only.
        const latest = await tx.subscription.findFirst({
          where: { tenantId: s.tenantId },
          orderBy: { createdAt: 'desc' },
          select: { id: true },
        });
        if (latest?.id !== s.id) continue;
        const to: SubscriptionStatus = s.cancelAtPeriodEnd
          ? 'canceled'
          : s.status === 'active'
            ? 'past_due'
            : 'expired';
        await tx.subscription.update({
          where: { id: s.id },
          data: { status: to, ...(to === 'canceled' ? { canceledAt: now } : {}) },
        });
        await this.audit.record(tx, {
          tenantId: s.tenantId,
          actorUserId: null,
          action: `subscription.${to}`,
          entityType: 'subscription',
          entityId: s.id,
          before: { status: s.status },
          after: { status: to },
        });
        const titles: Record<string, string> = {
          past_due: `Abonelik ödemesi bekleniyor: ${GRACE_DAYS} gün içinde ödeme yapılmazsa bazı modüller kapanacak`,
          expired: 'Aboneliğinizin süresi doldu',
          canceled: 'Aboneliğiniz sona erdi',
        };
        await this.notifications.notifyUsers(tx, await this.ownersOf(tx, s.tenantId), {
          tenantId: s.tenantId,
          type: 'subscription_expiring',
          title: titles[to]!,
          data: { href: '/app/subscription' },
        });
        out.push({ tenantId: s.tenantId, to });
      }
      return out;
    });
    for (const c of changes) this.entitlements.invalidate(c.tenantId);
    return { changed: changes.length };
  }
}
