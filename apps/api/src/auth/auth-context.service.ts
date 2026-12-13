import { Injectable } from '@nestjs/common';
import { PERMISSIONS, PORTAL_PERMISSIONS, type StaffPortal } from '@cosmospos/shared';
import { PrismaService } from '../prisma/prisma.service.js';
import { ALL_BRANCHES, type AuthContext } from './auth-context.js';
import type { AccessTokenClaims } from './access-token.service.js';

const PLATFORM_PERMISSIONS = new Set<string>(
  PERMISSIONS.filter((p) => p.scope === 'platform').map((p) => p.key),
);

/**
 * Resolves the live principal for a verified access token. Runs on every
 * authenticated request so revoked sessions, disabled users, suspended
 * tenants and permission changes take effect immediately.
 */
@Injectable()
export class AuthContextService {
  constructor(private readonly prisma: PrismaService) {}

  async resolve(claims: AccessTokenClaims): Promise<AuthContext | null> {
    const session = await this.prisma.withSystem((tx) =>
      tx.session.findUnique({
        where: { id: claims.sessionId },
        select: {
          userId: true,
          revokedAt: true,
          expiresAt: true,
          portal: true,
          user: {
            select: {
              id: true,
              email: true,
              status: true,
              deletedAt: true,
              tenantId: true,
              tenant: { select: { status: true, deletedAt: true } },
              userRoles: {
                select: {
                  branchId: true,
                  role: {
                    select: {
                      tenantId: true,
                      permissions: { select: { permission: { select: { key: true } } } },
                    },
                  },
                },
              },
            },
          },
        },
      }),
    );
    if (!session || session.revokedAt || session.expiresAt <= new Date()) return null;
    const user = session.user;
    if (user.id !== claims.userId || user.tenantId !== claims.tenantId) return null;
    if (user.status !== 'active' || user.deletedAt) return null;
    if (user.tenantId) {
      const tenant = user.tenant;
      if (
        !tenant ||
        tenant.deletedAt ||
        tenant.status === 'suspended' ||
        tenant.status === 'inactive'
      ) {
        return null;
      }
    }

    const portal = (
      ['waiter', 'kitchen'].includes(session.portal) ? session.portal : 'management'
    ) as StaffPortal;
    // A waiter or kitchen session never holds more than its screen needs.
    const allowed = portal === 'management' ? null : new Set(PORTAL_PERMISSIONS[portal]);
    const branchPermissions = new Map<string, Set<string>>();
    const permissions = new Set<string>();
    for (const assignment of user.userRoles) {
      // Defense in depth: never honour a role from another tenant.
      if (assignment.role.tenantId && assignment.role.tenantId !== user.tenantId) continue;
      const key = assignment.branchId ?? ALL_BRANCHES;
      const set = branchPermissions.get(key) ?? new Set<string>();
      for (const rp of assignment.role.permissions) {
        const perm = rp.permission.key;
        // Platform permissions only ever apply to platform users (tenant_id NULL).
        if (PLATFORM_PERMISSIONS.has(perm) !== (user.tenantId === null)) continue;
        if (allowed && !allowed.has(perm)) continue;
        set.add(perm);
        permissions.add(perm);
      }
      branchPermissions.set(key, set);
    }

    return {
      userId: user.id,
      email: user.email,
      tenantId: user.tenantId,
      sessionId: claims.sessionId,
      portal,
      isPlatformAdmin: user.tenantId === null,
      permissions,
      branchPermissions,
      branchScope: branchPermissions.has(ALL_BRANCHES) ? 'all' : [...branchPermissions.keys()],
    };
  }
}
