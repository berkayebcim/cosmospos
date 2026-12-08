import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { z } from 'zod';
import type { platformTenantCreateSchema } from '@orbitora/validation';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth-context.js';
import { SessionService } from '../auth/session.service.js';
import { TokenLinkService } from '../auth/token-link.service.js';
import type { RequestMeta } from '../common/request-meta.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** Platform (Orbit's Code) administration. Runs in system context, always audited. */
@Injectable()
export class PlatformService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly links: TokenLinkService,
    private readonly sessions: SessionService,
  ) {}

  plans() {
    return this.prisma.withSystem((tx) =>
      tx.plan.findMany({
        where: { isActive: true },
        orderBy: { sortOrder: 'asc' },
        select: { id: true, code: true, name: true, description: true, trialDays: true },
      }),
    );
  }

  async listTenants() {
    const tenants = await this.prisma.withSystem((tx) =>
      tx.tenant.findMany({
        where: { deletedAt: null },
        orderBy: { createdAt: 'desc' },
        include: {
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
        },
      }),
    );
    return tenants.map((t) => ({
      id: t.id,
      name: t.name,
      slug: t.slug,
      status: t.status,
      isDemo: t.isDemo,
      createdAt: t.createdAt,
      suspendedAt: t.suspendedAt,
      subscription: t.subscriptions[0]
        ? {
            status: t.subscriptions[0].status,
            plan: t.subscriptions[0].plan,
            trialEndsAt: t.subscriptions[0].trialEndsAt,
            currentPeriodEnd: t.subscriptions[0].currentPeriodEnd,
          }
        : null,
      branchCount: t._count.branches,
      userCount: t._count.users,
    }));
  }

  /** Creates restaurant + first branch + trial subscription + invited owner. */
  async createTenant(
    auth: AuthContext,
    input: z.infer<typeof platformTenantCreateSchema>,
    meta: RequestMeta,
  ) {
    try {
      return await this.prisma.withSystem(async (tx) => {
        const plan = await tx.plan.findFirst({ where: { code: input.planCode, isActive: true } });
        if (!plan) throw new BadRequestException('Geçersiz paket.');
        const ownerRole = await tx.role.findFirstOrThrow({
          where: { tenantId: null, key: 'owner' },
        });

        const tenant = await tx.tenant.create({
          data: {
            name: input.name,
            slug: input.slug,
            legalName: input.legalName ?? null,
            status: 'trial',
          },
        });
        const branch = await tx.branch.create({
          data: { tenantId: tenant.id, name: input.branch.name, slug: input.branch.slug },
        });
        const now = new Date();
        const trialEnd = new Date(now.getTime() + plan.trialDays * 86_400_000);
        await tx.subscription.create({
          data: {
            tenantId: tenant.id,
            planId: plan.id,
            status: 'trialing',
            trialEndsAt: trialEnd,
            currentPeriodStart: now,
            currentPeriodEnd: trialEnd,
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
          after: { name: tenant.name, slug: tenant.slug, plan: plan.code, ownerEmail: owner.email },
          meta,
        });
        return {
          tenant: { id: tenant.id, name: tenant.name, slug: tenant.slug, status: tenant.status },
          branch: { id: branch.id, name: branch.name, slug: branch.slug },
          owner: { id: owner.id, email: owner.email },
          invitation,
        };
      });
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
