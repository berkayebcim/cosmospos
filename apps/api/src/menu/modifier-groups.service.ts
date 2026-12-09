import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { z } from 'zod';
import type { ModifierGroupView } from '@cosmospos/types';
import type { modifierGroupSchema } from '@cosmospos/validation';
import { AuditService } from '../audit/audit.service.js';
import { assertCan, tenantOf, type AuthContext } from '../auth/auth-context.js';
import type { RequestMeta } from '../common/request-meta.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';

const GROUP_SELECT = {
  id: true,
  name: true,
  kind: true,
  minSelect: true,
  maxSelect: true,
  isActive: true,
  modifiers: {
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    select: { id: true, name: true, priceDeltaMinor: true, isActive: true, sortOrder: true },
  },
  _count: { select: { products: true } },
} satisfies Prisma.ModifierGroupSelect;
type Row = Prisma.ModifierGroupGetPayload<{ select: typeof GROUP_SELECT }>;

const view = (g: Row): ModifierGroupView => ({
  id: g.id,
  name: g.name,
  kind: g.kind,
  minSelect: g.minSelect,
  maxSelect: g.maxSelect,
  isActive: g.isActive,
  modifiers: g.modifiers,
  productCount: g._count.products,
});

type Input = z.infer<typeof modifierGroupSchema>;

/**
 * Extras with selection rules. Options are edited as a whole list; an option
 * that was already ordered is deactivated instead of deleted so that order
 * history keeps its reference (orders also store a name/price snapshot).
 */
@Injectable()
export class ModifierGroupsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(auth: AuthContext): Promise<ModifierGroupView[]> {
    const tenantId = tenantOf(auth);
    const rows = await this.prisma.withTenant(tenantId, (tx) =>
      tx.modifierGroup.findMany({
        where: { tenantId },
        orderBy: { name: 'asc' },
        select: GROUP_SELECT,
      }),
    );
    return rows.map(view);
  }

  async create(auth: AuthContext, input: Input, meta: RequestMeta) {
    assertCan(auth, 'product.edit', null);
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const group = await tx.modifierGroup.create({
        data: {
          tenantId,
          name: input.name,
          kind: input.kind,
          minSelect: input.minSelect,
          maxSelect: input.maxSelect,
          isActive: input.isActive,
        },
        select: { id: true },
      });
      await this.syncModifiers(tx, tenantId, group.id, input.modifiers);
      const row = await this.find(tx, tenantId, group.id);
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'modifier_group.created',
        entityType: 'modifier_group',
        entityId: group.id,
        after: { name: row.name, options: row.modifiers.length },
        meta,
      });
      return view(row);
    });
  }

  async update(auth: AuthContext, id: string, input: Input, meta: RequestMeta) {
    assertCan(auth, 'product.edit', null);
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const before = await this.find(tx, tenantId, id);
      await tx.modifierGroup.update({
        where: { id },
        data: {
          name: input.name,
          kind: input.kind,
          minSelect: input.minSelect,
          maxSelect: input.maxSelect,
          isActive: input.isActive,
        },
      });
      await this.syncModifiers(tx, tenantId, id, input.modifiers);
      const row = await this.find(tx, tenantId, id);
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'modifier_group.updated',
        entityType: 'modifier_group',
        entityId: id,
        before: {
          name: before.name,
          prices: before.modifiers.map((m) => [m.name, m.priceDeltaMinor]),
        },
        after: { name: row.name, prices: row.modifiers.map((m) => [m.name, m.priceDeltaMinor]) },
        meta,
      });
      return view(row);
    });
  }

  async remove(auth: AuthContext, id: string, meta: RequestMeta): Promise<void> {
    assertCan(auth, 'product.edit', null);
    const tenantId = tenantOf(auth);
    await this.prisma.withTenant(tenantId, async (tx) => {
      const row = await this.find(tx, tenantId, id);
      if (row._count.products > 0) {
        throw new ConflictException(
          'Bu ekstra grubu ürünlerde kullanılıyor. Önce ürünlerden kaldırın.',
        );
      }
      const ordered = await tx.orderItemModifier.count({
        where: { modifier: { modifierGroupId: id } },
      });
      if (ordered > 0) {
        // Keep history intact: deactivate instead of deleting.
        await tx.modifierGroup.update({ where: { id }, data: { isActive: false } });
      } else {
        await tx.modifierGroup.delete({ where: { id } });
      }
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: ordered > 0 ? 'modifier_group.deactivated' : 'modifier_group.deleted',
        entityType: 'modifier_group',
        entityId: id,
        before: { name: row.name },
        meta,
      });
    });
  }

  private async syncModifiers(
    tx: Tx,
    tenantId: string,
    groupId: string,
    items: Input['modifiers'],
  ) {
    const existing = await tx.productModifier.findMany({
      where: { modifierGroupId: groupId },
      select: { id: true, name: true },
    });
    const existingIds = new Set(existing.map((m) => m.id));
    const keep = new Set(items.flatMap((m) => (m.id ? [m.id] : [])));
    for (const id of keep) {
      if (!existingIds.has(id)) throw new NotFoundException('Ekstra seçeneği bu gruba ait değil.');
    }
    for (const old of existing.filter((m) => !keep.has(m.id))) {
      const used = await tx.orderItemModifier.count({ where: { modifierId: old.id } });
      if (used > 0) {
        // Already ordered: kept for history, hidden from menus.
        await tx.productModifier.update({
          where: { id: old.id },
          data: { isActive: false, sortOrder: 10_000 },
        });
      } else {
        await tx.productModifier.delete({ where: { id: old.id } });
      }
    }
    for (const [i, m] of items.entries()) {
      const data = {
        name: m.name,
        priceDeltaMinor: m.priceDeltaMinor,
        isActive: m.isActive,
        sortOrder: i,
      };
      if (m.id) await tx.productModifier.update({ where: { id: m.id }, data });
      else
        await tx.productModifier.create({ data: { ...data, tenantId, modifierGroupId: groupId } });
    }
  }

  private async find(tx: Tx, tenantId: string, id: string) {
    const row = await tx.modifierGroup.findFirst({ where: { id, tenantId }, select: GROUP_SELECT });
    if (!row) throw new NotFoundException('Ekstra grubu bulunamadı.');
    return row;
  }
}
