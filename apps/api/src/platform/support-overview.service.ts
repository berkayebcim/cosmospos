import { Injectable } from '@nestjs/common';
import type { Tx } from '../prisma/prisma.service.js';

/**
 * What the support team may see under an approved grant: configuration needed
 * to diagnose problems (branches, accounts and their roles, staff count, recent
 * audit trail). No secrets, no customer personal data, no financial records.
 */
@Injectable()
export class SupportOverviewService {
  async load(tx: Tx, tenantId: string) {
    const [branches, users, employees, audit] = await Promise.all([
      tx.branch.findMany({
        where: { tenantId, deletedAt: null },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          name: true,
          slug: true,
          city: true,
          timezone: true,
          currency: true,
          isActive: true,
          requireKitchenAcceptance: true,
          stockDeduction: true,
        },
      }),
      tx.user.findMany({
        where: { tenantId, deletedAt: null },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          email: true,
          fullName: true,
          status: true,
          lastLoginAt: true,
          mfaEnabledAt: true,
          userRoles: { select: { branchId: true, role: { select: { key: true, name: true } } } },
        },
      }),
      tx.employee.count({ where: { tenantId, isActive: true } }),
      tx.auditLog.findMany({
        where: { tenantId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          action: true,
          entityType: true,
          entityId: true,
          actorUserId: true,
          createdAt: true,
        },
      }),
    ]);
    return {
      branches,
      users: users.map((u) => ({
        id: u.id,
        email: u.email,
        fullName: u.fullName,
        status: u.status,
        lastLoginAt: u.lastLoginAt,
        mfaEnabled: Boolean(u.mfaEnabledAt),
        roles: u.userRoles.map((r) => ({
          key: r.role.key,
          name: r.role.name,
          branchId: r.branchId,
        })),
      })),
      activeEmployeeCount: employees,
      recentAudit: audit,
    };
  }
}
