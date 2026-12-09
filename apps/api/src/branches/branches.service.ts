import { Injectable, NotFoundException } from '@nestjs/common';
import type { z } from 'zod';
import type { branchCreateSchema, branchUpdateSchema } from '@cosmospos/validation';
import { AuditService } from '../audit/audit.service.js';
import {
  assertBranchAccess,
  branchesWith,
  assertCan,
  tenantOf,
  type AuthContext,
} from '../auth/auth-context.js';
import type { RequestMeta } from '../common/request-meta.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { EntitlementsService } from '../tenancy/entitlements.service.js';

const BRANCH_SELECT = {
  id: true,
  name: true,
  slug: true,
  addressLine: true,
  city: true,
  district: true,
  postalCode: true,
  phone: true,
  taxOffice: true,
  taxNumber: true,
  openingHours: true,
  stockDeduction: true,
  requireKitchenAcceptance: true,
  email: true,
  timezone: true,
  currency: true,
  defaultTaxRateBps: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const;

@Injectable()
export class BranchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly entitlements: EntitlementsService,
  ) {}

  /**
   * The caller's branches. Staff without `branch.view` need them to work, but do
   * not get the company's contact and tax details.
   */
  async list(auth: AuthContext) {
    const tenantId = tenantOf(auth);
    const rows = await this.prisma.withTenant(tenantId, (tx) =>
      tx.branch.findMany({
        where: {
          deletedAt: null,
          ...(auth.branchScope === 'all' ? {} : { id: { in: [...auth.branchScope] } }),
        },
        orderBy: { createdAt: 'asc' },
        select: BRANCH_SELECT,
      }),
    );
    const full = branchesWith(auth, 'branch.view');
    return rows.map((b) =>
      full === 'all' || full.includes(b.id)
        ? b
        : { ...b, email: null, taxOffice: null, taxNumber: null },
    );
  }

  async get(auth: AuthContext, id: string) {
    assertBranchAccess(auth, id);
    const branch = await this.prisma.withTenant(tenantOf(auth), (tx) =>
      tx.branch.findFirst({ where: { id, deletedAt: null }, select: BRANCH_SELECT }),
    );
    if (!branch) throw new NotFoundException('Şube bulunamadı.');
    return branch;
  }

  async create(auth: AuthContext, input: z.infer<typeof branchCreateSchema>, meta: RequestMeta) {
    const tenantId = tenantOf(auth);
    assertCan(auth, 'branch.manage', null);
    return this.prisma.withTenant(tenantId, async (tx) => {
      // Serialize concurrent creations so the plan limit cannot be overshot.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`branches:${tenantId}`}))`;
      const count = await tx.branch.count({ where: { deletedAt: null } });
      await this.entitlements.assertWithinLimit(tx, tenantId, 'limit.branches', count);
      const branch = await tx.branch.create({
        data: { ...input, tenantId },
        select: BRANCH_SELECT,
      });
      await this.audit.record(tx, {
        tenantId,
        branchId: branch.id,
        actorUserId: auth.userId,
        action: 'branch.created',
        entityType: 'branch',
        entityId: branch.id,
        after: { name: branch.name, slug: branch.slug },
        meta,
      });
      return branch;
    });
  }

  async update(
    auth: AuthContext,
    id: string,
    input: z.infer<typeof branchUpdateSchema>,
    meta: RequestMeta,
  ) {
    assertBranchAccess(auth, id);
    assertCan(auth, 'branch.manage', id);
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const before = await tx.branch.findFirst({
        where: { id, deletedAt: null },
        select: BRANCH_SELECT,
      });
      if (!before) throw new NotFoundException('Şube bulunamadı.');
      const branch = await tx.branch.update({ where: { id }, data: input, select: BRANCH_SELECT });
      await this.audit.record(tx, {
        tenantId,
        branchId: id,
        actorUserId: auth.userId,
        action: 'branch.updated',
        entityType: 'branch',
        entityId: id,
        before: JSON.parse(JSON.stringify(before)),
        after: JSON.parse(JSON.stringify(input)),
        meta,
      });
      return branch;
    });
  }
}
