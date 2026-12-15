import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { z } from 'zod';
import type { Paginated } from '@cosmospos/types';
import type {
  platformAuditQuerySchema,
  platformTenantCreateSchema,
  platformTenantQuerySchema,
  platformTenantUpdateSchema,
} from '@cosmospos/validation';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth-context.js';
import { SessionService } from '../auth/session.service.js';
import { MailService } from '../mail/mail.service.js';
import { TokenLinkService } from '../auth/token-link.service.js';
import type { RequestMeta } from '../common/request-meta.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

const TENANT_SUMMARY_INCLUDE = {
  subscriptions: {
    orderBy: { createdAt: 'desc' },
    take: 1,
    include: { plan: { select: { code: true, name: true } } },
  },
  _count: {
    select: {
      branches: { where: { deletedAt: null } },
      users: { where: { deletedAt: null } },
    },
  },
} as const satisfies Prisma.TenantInclude;

type TenantSummaryRow = Prisma.TenantGetPayload<{ include: typeof TENANT_SUMMARY_INCLUDE }>;

function summary(t: TenantSummaryRow) {
  const sub = t.subscriptions[0];
  return {
    id: t.id,
    name: t.name,
    slug: t.slug,
    status: t.status,
    isDemo: t.isDemo,
    createdAt: t.createdAt,
    suspendedAt: t.suspendedAt,
    subscription: sub
      ? {
          status: sub.status,
          plan: sub.plan,
          trialEndsAt: sub.trialEndsAt,
          currentPeriodEnd: sub.currentPeriodEnd,
        }
      : null,
    branchCount: t._count.branches,
    userCount: t._count.users,
  };
}

/** Platform (Galaxy's Code) administration. Runs in system context, always audited. */
@Injectable()
export class PlatformService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly links: TokenLinkService,
    private readonly sessions: SessionService,
    private readonly mail: MailService,
  ) {}

  plans() {
    return this.prisma.withSystem((tx) =>
      tx.plan.findMany({
        where: { isActive: true },
        orderBy: { sortOrder: 'asc' },
        select: {
          id: true,
          code: true,
          name: true,
          description: true,
          trialDays: true,
          priceMonthlyMinor: true,
          priceYearlyMinor: true,
          currency: true,
        },
      }),
    );
  }

  async listTenants(q: z.infer<typeof platformTenantQuerySchema>): Promise<Paginated<unknown>> {
    const where: Prisma.TenantWhereInput = {
      deletedAt: null,
      ...(q.status ? { status: q.status } : {}),
      ...(q.search
        ? {
            OR: [
              { name: { contains: q.search, mode: 'insensitive' } },
              { slug: { contains: q.search.toLowerCase() } },
              { legalName: { contains: q.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [tenants, total] = await this.prisma.withSystem(
      async (tx) =>
        [
          await tx.tenant.findMany({
            where,
            orderBy: { createdAt: 'desc' },
            skip: (q.page - 1) * q.pageSize,
            take: q.pageSize,
            include: TENANT_SUMMARY_INCLUDE,
          }),
          await tx.tenant.count({ where }),
        ] as const,
    );
    return { items: tenants.map(summary), page: q.page, pageSize: q.pageSize, total };
  }

  /** Platform-level facts about one tenant. Tenant business data needs support access (OI-27). */
  async getTenant(tenantId: string) {
    return this.prisma.withSystem(async (tx) => {
      const tenant = await tx.tenant.findFirst({
        where: { id: tenantId, deletedAt: null },
        include: TENANT_SUMMARY_INCLUDE,
      });
      if (!tenant) throw new NotFoundException('İşletme bulunamadı.');
      const [owners, employees, activity, activeGrant] = await Promise.all([
        tx.user.findMany({
          where: {
            tenantId,
            deletedAt: null,
            userRoles: { some: { role: { key: 'owner', tenantId: null } } },
          },
          select: { id: true, email: true, fullName: true, status: true, lastLoginAt: true },
          orderBy: { createdAt: 'asc' },
        }),
        tx.employee.count({ where: { tenantId, isActive: true } }),
        tx.auditLog.findMany({
          where: {
            tenantId,
            OR: [
              { action: { startsWith: 'platform.' } },
              { action: { startsWith: 'support_access.' } },
            ],
          },
          orderBy: { createdAt: 'desc' },
          take: 20,
          select: { id: true, action: true, actorUserId: true, after: true, createdAt: true },
        }),
        tx.supportAccessGrant.findFirst({
          where: { tenantId, status: 'approved', revokedAt: null, expiresAt: { gt: new Date() } },
          select: { id: true, expiresAt: true },
        }),
      ]);
      return {
        ...summary(tenant),
        legalName: tenant.legalName,
        suspendReason: tenant.suspendReason,
        owners,
        activeEmployeeCount: employees,
        platformActivity: activity,
        supportAccess: activeGrant,
      };
    });
  }

  async updateTenant(
    auth: AuthContext,
    tenantId: string,
    input: z.infer<typeof platformTenantUpdateSchema>,
    meta: RequestMeta,
  ) {
    return this.prisma.withSystem(async (tx) => {
      const before = await tx.tenant.findFirst({ where: { id: tenantId, deletedAt: null } });
      if (!before) throw new NotFoundException('İşletme bulunamadı.');
      const updated = await tx.tenant.update({
        where: { id: tenantId },
        data: { name: input.name, legalName: input.legalName },
      });
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'platform.tenant_updated',
        entityType: 'tenant',
        entityId: tenantId,
        before: { name: before.name, legalName: before.legalName },
        after: { name: updated.name, legalName: updated.legalName },
        meta,
      });
      return { id: updated.id, name: updated.name, legalName: updated.legalName };
    });
  }

  /** New invitation link for an owner who has not accepted yet (also e-mailed when SMTP is set). */
  async reissueOwnerInvitation(
    auth: AuthContext,
    tenantId: string,
    userId: string,
    meta: RequestMeta,
  ) {
    const { invitation, email } = await this.prisma.withSystem(async (tx) => {
      const owner = await tx.user.findFirst({
        where: {
          id: userId,
          tenantId,
          deletedAt: null,
          userRoles: { some: { role: { key: 'owner', tenantId: null } } },
        },
      });
      if (!owner) throw new NotFoundException('İşletme sahibi bulunamadı.');
      if (owner.status !== 'invited')
        throw new BadRequestException('Bu kullanıcı daveti zaten kabul etti.');
      const invitation = await this.links.issueLink(tx, {
        userId: owner.id,
        type: 'invitation',
        createdById: auth.userId,
      });
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'platform.owner_invitation_reissued',
        entityType: 'user',
        entityId: owner.id,
        meta,
      });
      // Owners are always created with an e-mail address.
      return { invitation, email: owner.email! };
    });
    invitation.emailed = await this.mail.tokenLink(
      email,
      'invitation',
      invitation.url,
      invitation.expiresAt,
    );
    return invitation;
  }

  async metrics() {
    return this.prisma.withSystem(async (tx) => {
      const now = new Date();
      const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));
      const [byStatus, branches, users, trialsEnding, monthly] = await Promise.all([
        tx.tenant.groupBy({ by: ['status'], where: { deletedAt: null }, _count: { _all: true } }),
        tx.branch.count({ where: { deletedAt: null, tenant: { deletedAt: null } } }),
        tx.user.count({ where: { deletedAt: null, tenantId: { not: null } } }),
        tx.subscription.count({
          where: {
            status: 'trialing',
            trialEndsAt: { gte: now, lte: new Date(now.getTime() + 7 * 86_400_000) },
            tenant: { deletedAt: null, status: { not: 'suspended' } },
          },
        }),
        tx.$queryRaw<{ month: string; count: bigint }[]>`
          SELECT to_char(date_trunc('month', created_at AT TIME ZONE 'UTC'), 'YYYY-MM') AS month,
                 count(*) AS count
          FROM tenants
          WHERE deleted_at IS NULL AND created_at >= ${from}
          GROUP BY 1 ORDER BY 1`,
      ]);
      const counts = Object.fromEntries(byStatus.map((r) => [r.status, r._count._all]));
      const monthMap = new Map(monthly.map((r) => [r.month, Number(r.count)]));
      const newTenantsByMonth = Array.from({ length: 12 }, (_, i) => {
        const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + i, 1));
        const key = d.toISOString().slice(0, 7);
        return { month: key, count: monthMap.get(key) ?? 0 };
      });
      return {
        tenants: {
          total: Object.values(counts).reduce((a, b) => a + b, 0),
          trial: counts.trial ?? 0,
          active: counts.active ?? 0,
          suspended: counts.suspended ?? 0,
          inactive: counts.inactive ?? 0,
        },
        branches,
        users,
        trialsEndingIn7Days: trialsEnding,
        newTenantsByMonth,
      };
    });
  }

  async auditLogs(q: z.infer<typeof platformAuditQuerySchema>): Promise<Paginated<unknown>> {
    const where: Prisma.AuditLogWhereInput = {
      ...(q.platformOnly ? { tenantId: null } : q.tenantId ? { tenantId: q.tenantId } : {}),
      ...(q.action ? { action: { startsWith: q.action } } : {}),
    };
    const [items, total] = await this.prisma.withSystem(
      async (tx) =>
        [
          await tx.auditLog.findMany({
            where,
            orderBy: { createdAt: 'desc' },
            skip: (q.page - 1) * q.pageSize,
            take: q.pageSize,
            include: { tenant: { select: { name: true } } },
          }),
          await tx.auditLog.count({ where }),
        ] as const,
    );
    return { items, page: q.page, pageSize: q.pageSize, total };
  }

  /** Creates restaurant + first branch + trial subscription + invited owner. */
  async createTenant(
    auth: AuthContext,
    input: z.infer<typeof platformTenantCreateSchema>,
    meta: RequestMeta,
  ) {
    try {
      const created = await this.prisma.withSystem(async (tx) => {
        const plan = await tx.plan.findFirst({ where: { code: input.planCode, isActive: true } });
        if (!plan) throw new BadRequestException('Geçersiz paket.');
        const ownerRole = await tx.role.findFirstOrThrow({
          where: { tenantId: null, key: 'owner' },
        });

        const trialDays = input.trialDays ?? plan.trialDays;
        const trial = trialDays > 0;
        const tenant = await tx.tenant.create({
          data: {
            name: input.name,
            slug: input.slug,
            legalName: input.legalName ?? null,
            status: trial ? 'trial' : 'active',
          },
        });
        const branch = await tx.branch.create({
          data: { tenantId: tenant.id, name: input.branch.name, slug: input.branch.slug },
        });
        const now = new Date();
        // Without a trial the package starts now for one billing period; the platform records
        // the payment on an invoice, otherwise the period ends as past due like any other.
        const periodEnd = trial
          ? new Date(now.getTime() + trialDays * 86_400_000)
          : addCycle(now, input.billingCycle);
        await tx.subscription.create({
          data: {
            tenantId: tenant.id,
            planId: plan.id,
            status: trial ? 'trialing' : 'active',
            billingCycle: input.billingCycle,
            trialEndsAt: trial ? periodEnd : null,
            currentPeriodStart: now,
            currentPeriodEnd: periodEnd,
          },
        });
        const owner = await tx.user.create({
          data: {
            tenantId: tenant.id,
            email: input.owner.email,
            fullName: input.owner.fullName,
            status: 'invited',
          },
        });
        await tx.userRole.create({
          data: { userId: owner.id, roleId: ownerRole.id, branchId: null },
        });
        const invitation = await this.links.issueLink(tx, {
          userId: owner.id,
          type: 'invitation',
          createdById: auth.userId,
        });
        await this.audit.record(tx, {
          tenantId: tenant.id,
          actorUserId: auth.userId,
          action: 'platform.tenant_created',
          entityType: 'tenant',
          entityId: tenant.id,
          after: {
            name: tenant.name,
            slug: tenant.slug,
            plan: plan.code,
            trialDays,
            billingCycle: input.billingCycle,
            ownerEmail: owner.email,
          },
          meta,
        });
        return {
          tenant: { id: tenant.id, name: tenant.name, slug: tenant.slug, status: tenant.status },
          branch: { id: branch.id, name: branch.name, slug: branch.slug },
          owner: { id: owner.id, email: owner.email! },
          invitation,
        };
      });
      created.invitation.emailed = await this.mail.tokenLink(
        created.owner.email,
        'invitation',
        created.invitation.url,
        created.invitation.expiresAt,
      );
      return created;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('Bu işletme kısa adı veya e-posta adresi zaten kullanılıyor.');
      }
      throw err;
    }
  }

  async setSuspended(
    auth: AuthContext,
    tenantId: string,
    suspend: boolean,
    reason: string | null,
    meta: RequestMeta,
  ) {
    return this.prisma.withSystem(async (tx) => {
      const tenant = await tx.tenant.findFirst({ where: { id: tenantId, deletedAt: null } });
      if (!tenant) throw new NotFoundException('İşletme bulunamadı.');
      if (suspend && tenant.status === 'suspended') return { id: tenant.id, status: tenant.status };
      if (!suspend && tenant.status !== 'suspended') {
        throw new BadRequestException('İşletme askıda değil.');
      }
      let revoked = 0;
      if (suspend) {
        const result = await tx.session.updateMany({
          where: { revokedAt: null, user: { tenantId } },
          data: { revokedAt: new Date(), revokedReason: 'tenant_suspended' },
        });
        revoked = result.count;
      }
      // Reactivation returns to trial if the latest subscription is still trialing.
      const latest = await tx.subscription.findFirst({
        where: { tenantId },
        orderBy: { createdAt: 'desc' },
      });
      const updated = await tx.tenant.update({
        where: { id: tenantId },
        data: suspend
          ? { status: 'suspended', suspendedAt: new Date(), suspendReason: reason }
          : {
              status: latest?.status === 'trialing' ? 'trial' : 'active',
              suspendedAt: null,
              suspendReason: null,
            },
      });
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: suspend ? 'platform.tenant_suspended' : 'platform.tenant_reactivated',
        entityType: 'tenant',
        entityId: tenantId,
        before: { status: tenant.status },
        after: { status: updated.status, reason, sessionsRevoked: revoked },
        meta,
      });
      return { id: updated.id, status: updated.status };
    });
  }
}

/** Same calendar day one month or one year later (clamped to the month's last day). */
function addCycle(from: Date, cycle: 'monthly' | 'yearly'): Date {
  const d = new Date(from);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + (cycle === 'yearly' ? 12 : 1));
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}
