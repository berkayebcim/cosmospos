import { Injectable, NotFoundException } from '@nestjs/common';
import type { z } from 'zod';
import type { tenantSettingsUpdateSchema } from '@cosmospos/validation';
import { AuditService } from '../audit/audit.service.js';
import { tenantOf, type AuthContext } from '../auth/auth-context.js';
import type { RequestMeta } from '../common/request-meta.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import { EntitlementsService } from '../tenancy/entitlements.service.js';

interface ContactSettings {
  contactEmail?: string | null;
  contactPhone?: string | null;
  website?: string | null;
}

/** The signed-in user's own business: profile, contact details, plan usage. */
@Injectable()
export class TenantService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly entitlements: EntitlementsService,
  ) {}

  async get(auth: AuthContext) {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, (tx) => this.load(tx, tenantId));
  }

  async update(
    auth: AuthContext,
    input: z.infer<typeof tenantSettingsUpdateSchema>,
    meta: RequestMeta,
  ) {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const before = await tx.tenant.findFirst({ where: { id: tenantId } });
      if (!before) throw new NotFoundException('İşletme bulunamadı.');
      const settings = { ...(before.settings as Prisma.JsonObject) } as Prisma.JsonObject;
      for (const key of ['contactEmail', 'contactPhone', 'website'] as const) {
        if (input[key] !== undefined) settings[key] = input[key];
      }
      // tenants has no tenant_id column: the RLS policy does not cover it, so
      // the row is always addressed by the principal's own tenant id.
      await tx.tenant.update({
        where: { id: tenantId },
        data: {
          name: input.name,
          legalName: input.legalName,
          settings,
        },
      });
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'tenant.settings_updated',
        entityType: 'tenant',
        entityId: tenantId,
        before: {
          name: before.name,
          legalName: before.legalName,
          settings: before.settings as Prisma.JsonObject,
        },
        after: JSON.parse(JSON.stringify(input)) as Prisma.InputJsonValue,
        meta,
      });
      return this.load(tx, tenantId);
    });
  }

  private async load(tx: Tx, tenantId: string) {
    const tenant = await tx.tenant.findFirst({
      where: { id: tenantId, deletedAt: null },
      include: {
        subscriptions: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          include: { plan: { select: { code: true, name: true } } },
        },
      },
    });
    if (!tenant) throw new NotFoundException('İşletme bulunamadı.');
    const [branches, users, employees] = await Promise.all([
      tx.branch.count({ where: { tenantId, deletedAt: null } }),
      tx.user.count({ where: { tenantId, deletedAt: null } }),
      tx.employee.count({ where: { tenantId, isActive: true } }),
    ]);
    const sub = tenant.subscriptions[0] ?? null;
    const limits = sub
      ? {
          branches: await this.entitlements.limit(tx, tenantId, 'limit.branches').catch(() => null),
          users: await this.entitlements.limit(tx, tenantId, 'limit.users').catch(() => null),
        }
      : { branches: null, users: null };
    const settings = (tenant.settings ?? {}) as ContactSettings;
    return {
      id: tenant.id,
      name: tenant.name,
      slug: tenant.slug,
      legalName: tenant.legalName,
      status: tenant.status,
      isDemo: tenant.isDemo,
      createdAt: tenant.createdAt,
      contactEmail: settings.contactEmail ?? null,
      contactPhone: settings.contactPhone ?? null,
      website: settings.website ?? null,
      subscription: sub
        ? {
            status: sub.status,
            plan: sub.plan,
            trialEndsAt: sub.trialEndsAt,
            currentPeriodEnd: sub.currentPeriodEnd,
          }
        : null,
      usage: {
        branches: { used: branches, limit: limits.branches },
        users: { used: users, limit: limits.users },
        activeEmployees: employees,
      },
    };
  }
}
