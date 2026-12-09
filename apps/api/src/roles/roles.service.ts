import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { z } from 'zod';
import { PERMISSIONS, SYSTEM_ROLES } from '@cosmospos/shared';
import type { roleCreateSchema, roleUpdateSchema } from '@cosmospos/validation';
import { AuditService } from '../audit/audit.service.js';
import { assertCan, can, tenantOf, type AuthContext } from '../auth/auth-context.js';
import type { RequestMeta } from '../common/request-meta.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';

const TENANT_PERMISSIONS = PERMISSIONS.filter((p) => p.scope === 'tenant');
const TENANT_PERMISSION_KEYS = new Set<string>(TENANT_PERMISSIONS.map((p) => p.key));
const SYSTEM_KEYS = new Set<string>(SYSTEM_ROLES.map((r) => r.key));

@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  permissionCatalog() {
    return TENANT_PERMISSIONS.map(({ key, group, description }) => ({ key, group, description }));
  }

  async list(auth: AuthContext) {
    const tenantId = tenantOf(auth);
    const roles = await this.prisma.withTenant(tenantId, (tx) =>
      tx.role.findMany({
        where: {
          OR: [{ tenantId }, { tenantId: null, isSystem: true }],
          // Platform roles are never visible to tenants.
          permissions: { none: { permission: { scope: 'platform' } } },
        },
        orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
        include: {
          permissions: { include: { permission: { select: { key: true } } } },
          _count: { select: { userRoles: { where: { user: { tenantId } } } } },
        },
      }),
    );
    return roles.map((r) => ({
      id: r.id,
      key: r.key,
      name: r.name,
      description: r.description,
      isSystem: r.isSystem,
      permissions: r.permissions.map((p) => p.permission.key).sort(),
      assignedUsers: r._count.userRoles,
    }));
  }

  private assertPermissionSet(auth: AuthContext, keys: string[]): void {
    const unknown = keys.filter((k) => !TENANT_PERMISSION_KEYS.has(k));
    if (unknown.length) {
      throw new BadRequestException({ message: 'Geçersiz yetki anahtarı.', details: { unknown } });
    }
    // Custom roles are tenant-wide templates: you can only include what you hold tenant-wide.
    const missing = keys.filter((k) => !can(auth, k, null));
    if (missing.length) {
      throw new ForbiddenException({
        message: 'Sahip olmadığınız yetkileri bir role ekleyemezsiniz.',
        details: { code: 'privilege_escalation', missing },
      });
    }
  }

  private async setPermissions(tx: Tx, roleId: string, keys: string[]): Promise<void> {
    const permissions = await tx.permission.findMany({ where: { key: { in: keys } } });
    await tx.rolePermission.deleteMany({ where: { roleId } });
    if (permissions.length) {
      await tx.rolePermission.createMany({
        data: permissions.map((p) => ({ roleId, permissionId: p.id })),
      });
    }
  }

  private async loadCustom(tx: Tx, tenantId: string, id: string) {
    const role = await tx.role.findFirst({ where: { id, tenantId } });
    if (!role) {
      const system = await tx.role.findFirst({ where: { id, tenantId: null } });
      if (system) throw new ForbiddenException('Sistem rolleri değiştirilemez.');
      throw new NotFoundException('Rol bulunamadı.');
    }
    return role;
  }

  async create(auth: AuthContext, input: z.infer<typeof roleCreateSchema>, meta: RequestMeta) {
    const tenantId = tenantOf(auth);
    assertCan(auth, 'role.manage', null);
    if (SYSTEM_KEYS.has(input.key))
      throw new ConflictException('Bu rol anahtarı sisteme ayrılmıştır.');
    const keys = [...new Set(input.permissions)];
    this.assertPermissionSet(auth, keys);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const role = await tx.role.create({
        data: {
          tenantId,
          key: input.key,
          name: input.name,
          description: input.description ?? null,
        },
      });
      await this.setPermissions(tx, role.id, keys);
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'role.created',
        entityType: 'role',
        entityId: role.id,
        after: { key: role.key, name: role.name, permissions: keys },
        meta,
      });
      return { ...role, permissions: keys.sort() };
    });
  }

  async update(
    auth: AuthContext,
    id: string,
    input: z.infer<typeof roleUpdateSchema>,
    meta: RequestMeta,
  ) {
    const tenantId = tenantOf(auth);
    assertCan(auth, 'role.manage', null);
    const keys = input.permissions ? [...new Set(input.permissions)] : undefined;
    if (keys) this.assertPermissionSet(auth, keys);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const before = await this.loadCustom(tx, tenantId, id);
      const role = await tx.role.update({
        where: { id },
        data: {
          ...(input.name ? { name: input.name } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
        },
      });
      if (keys) await this.setPermissions(tx, id, keys);
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'role.updated',
        entityType: 'role',
        entityId: id,
        before: { name: before.name },
        after: { ...input },
        meta,
      });
      return role;
    });
  }

  async remove(auth: AuthContext, id: string, meta: RequestMeta): Promise<void> {
    const tenantId = tenantOf(auth);
    assertCan(auth, 'role.manage', null);
    await this.prisma.withTenant(tenantId, async (tx) => {
      const role = await this.loadCustom(tx, tenantId, id);
      const assigned = await tx.userRole.count({ where: { roleId: id } });
      if (assigned > 0) {
        throw new ConflictException('Bu rol kullanıcılara atanmış. Önce atamaları kaldırın.');
      }
      await tx.role.delete({ where: { id } });
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'role.deleted',
        entityType: 'role',
        entityId: id,
        before: { key: role.key, name: role.name },
        meta,
      });
    });
  }
}
