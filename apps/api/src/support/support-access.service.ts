import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { z } from 'zod';
import type {
  supportAccessDecisionSchema,
  supportAccessRequestSchema,
} from '@cosmospos/validation';
import { AuditService } from '../audit/audit.service.js';
import { tenantOf, type AuthContext } from '../auth/auth-context.js';
import type { RequestMeta } from '../common/request-meta.js';
import { Prisma } from '../generated/prisma/client.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';

type Grant = Prisma.SupportAccessGrantGetPayload<object>;

export type GrantState = 'requested' | 'active' | 'expired' | 'rejected' | 'revoked' | 'cancelled';

export function grantState(g: Grant, now = new Date()): GrantState {
  if (g.status === 'approved') return g.expiresAt && g.expiresAt > now ? 'active' : 'expired';
  return g.status;
}

/**
 * OI-27 controlled support access. The platform can read a tenant's data only
 * while an approved, unexpired, unrevoked grant exists. Every request,
 * decision and data access is written to the tenant's audit log, and the
 * tenant's administrators are notified.
 */
@Injectable()
export class SupportAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  // ------------------------------------------------------- platform side ---

  async request(
    auth: AuthContext,
    tenantId: string,
    input: z.infer<typeof supportAccessRequestSchema>,
    meta: RequestMeta,
  ) {
    try {
      return await this.prisma.withSystem(async (tx) => {
        const tenant = await tx.tenant.findFirst({ where: { id: tenantId, deletedAt: null } });
        if (!tenant) throw new NotFoundException('İşletme bulunamadı.');
        const active = await this.activeGrant(tx, tenantId);
        if (active)
          throw new ConflictException('Bu işletme için zaten etkin bir destek erişimi var.');
        const grant = await tx.supportAccessGrant.create({
          data: {
            tenantId,
            requestedById: auth.userId,
            reason: input.reason,
            durationHours: input.durationHours,
          },
        });
        await this.audit.record(tx, {
          tenantId,
          actorUserId: auth.userId,
          action: 'support_access.requested',
          entityType: 'support_access',
          entityId: grant.id,
          after: { reason: input.reason, durationHours: input.durationHours },
          meta,
        });
        const approvers = await this.notifications.tenantUsersWith(
          tx,
          tenantId,
          'tenant.settings.manage',
        );
        await this.notifications.notifyUsers(tx, approvers, {
          tenantId,
          type: 'system',
          title: 'Destek erişimi talebi',
          body: `Galaxy's Code destek ekibi ${input.durationHours} saatlik salt okunur erişim istiyor: ${input.reason}`,
          data: {
            kind: 'support_access_requested',
            grantId: grant.id,
            href: '/app/settings/support-access',
          },
        });
        return this.platformView(grant, tenant.name);
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('Bu işletme için yanıt bekleyen bir talep zaten var.');
      }
      throw err;
    }
  }

  async listForPlatform() {
    const grants = await this.prisma.withSystem((tx) =>
      tx.supportAccessGrant.findMany({
        orderBy: { createdAt: 'desc' },
        take: 200,
        include: { tenant: { select: { name: true } } },
      }),
    );
    return grants.map((g) => this.platformView(g, g.tenant.name));
  }

  /** Platform withdraws a pending request or ends an active grant early. */
  async cancel(auth: AuthContext, grantId: string, meta: RequestMeta) {
    return this.prisma.withSystem(async (tx) => {
      const grant = await tx.supportAccessGrant.findFirst({
        where: { id: grantId },
        include: { tenant: { select: { name: true } } },
      });
      if (!grant) throw new NotFoundException('Talep bulunamadı.');
      const state = grantState(grant);
      if (state !== 'requested' && state !== 'active') {
        throw new BadRequestException('Bu talep artık değiştirilemez.');
      }
      const updated = await tx.supportAccessGrant.update({
        where: { id: grantId },
        data:
          state === 'requested'
            ? { status: 'cancelled' }
            : { status: 'revoked', revokedAt: new Date() },
      });
      await this.audit.record(tx, {
        tenantId: grant.tenantId,
        actorUserId: auth.userId,
        action:
          state === 'requested' ? 'support_access.cancelled' : 'support_access.ended_by_platform',
        entityType: 'support_access',
        entityId: grantId,
        meta,
      });
      return this.platformView(updated, grant.tenant.name);
    });
  }

  /**
   * Runs `fn` with read access to one tenant, only under an active grant.
   * The access itself is audited in the tenant's log.
   */
  async withGrant<T>(
    auth: AuthContext,
    tenantId: string,
    what: string,
    meta: RequestMeta,
    fn: (tx: Tx) => Promise<T>,
  ): Promise<T> {
    const grant = await this.prisma.withSystem((tx) => this.activeGrant(tx, tenantId));
    if (!grant) {
      throw new ForbiddenException({
        message: 'Bu işletmenin verisine erişim için onaylanmış bir destek erişimi gerekiyor.',
        details: { code: 'support_access_required' },
      });
    }
    // Reads run in the tenant's own RLS context, never in bypass mode.
    const result = await this.prisma.withTenant(tenantId, fn);
    await this.prisma.withSystem(async (tx) => {
      await tx.supportAccessGrant.update({
        where: { id: grant.id },
        data: { lastAccessedAt: new Date() },
      });
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'support_access.data_viewed',
        entityType: 'support_access',
        entityId: grant.id,
        after: { what },
        meta,
      });
    });
    return result;
  }

  // --------------------------------------------------------- tenant side ---

  async listForTenant(auth: AuthContext) {
    const tenantId = tenantOf(auth);
    const grants = await this.prisma.withTenant(tenantId, (tx) =>
      tx.supportAccessGrant.findMany({
        where: { tenantId },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    );
    return grants.map((g) => this.tenantView(g));
  }

  async decide(
    auth: AuthContext,
    grantId: string,
    input: z.infer<typeof supportAccessDecisionSchema>,
    meta: RequestMeta,
  ) {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const grant = await this.findTenantGrant(tx, tenantId, grantId);
      if (grant.status !== 'requested') throw new BadRequestException('Bu talep zaten yanıtlandı.');
      if (input.durationHours && input.durationHours > grant.durationHours) {
        throw new BadRequestException('Süre, talep edilen süreden uzun olamaz.');
      }
      const now = new Date();
      const hours = input.durationHours ?? grant.durationHours;
      const updated = await tx.supportAccessGrant.update({
        where: { id: grantId },
        data: input.approve
          ? {
              status: 'approved',
              decidedById: auth.userId,
              decidedAt: now,
              decisionNote: input.note ?? null,
              durationHours: hours,
              expiresAt: new Date(now.getTime() + hours * 3_600_000),
            }
          : {
              status: 'rejected',
              decidedById: auth.userId,
              decidedAt: now,
              decisionNote: input.note ?? null,
            },
      });
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: input.approve ? 'support_access.approved' : 'support_access.rejected',
        entityType: 'support_access',
        entityId: grantId,
        after: { durationHours: input.approve ? hours : null, note: input.note ?? null },
        meta,
      });
      return this.tenantView(updated);
    });
  }

  async revoke(auth: AuthContext, grantId: string, meta: RequestMeta) {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const grant = await this.findTenantGrant(tx, tenantId, grantId);
      if (grantState(grant) !== 'active') throw new BadRequestException('Etkin bir erişim değil.');
      const updated = await tx.supportAccessGrant.update({
        where: { id: grantId },
        data: { status: 'revoked', revokedAt: new Date() },
      });
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'support_access.revoked',
        entityType: 'support_access',
        entityId: grantId,
        meta,
      });
      return this.tenantView(updated);
    });
  }

  // ------------------------------------------------------------ helpers ---

  private activeGrant(tx: Tx, tenantId: string) {
    return tx.supportAccessGrant.findFirst({
      where: { tenantId, status: 'approved', revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { expiresAt: 'desc' },
    });
  }

  private async findTenantGrant(tx: Tx, tenantId: string, grantId: string) {
    const grant = await tx.supportAccessGrant.findFirst({ where: { id: grantId, tenantId } });
    if (!grant) throw new NotFoundException('Talep bulunamadı.');
    return grant;
  }

  private tenantView(g: Grant) {
    return {
      id: g.id,
      reason: g.reason,
      durationHours: g.durationHours,
      state: grantState(g),
      decisionNote: g.decisionNote,
      decidedAt: g.decidedAt,
      expiresAt: g.expiresAt,
      revokedAt: g.revokedAt,
      lastAccessedAt: g.lastAccessedAt,
      createdAt: g.createdAt,
    };
  }

  private platformView(g: Grant, tenantName: string) {
    return { ...this.tenantView(g), tenantId: g.tenantId, tenantName };
  }
}
