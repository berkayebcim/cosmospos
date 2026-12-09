import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { z } from 'zod';
import type { CategoryView } from '@cosmospos/types';
import type {
  categoryCreateSchema,
  categoryUpdateSchema,
  reorderSchema,
} from '@cosmospos/validation';
import { AuditService } from '../audit/audit.service.js';
import { assertCan, tenantOf, type AuthContext } from '../auth/auth-context.js';
import type { RequestMeta } from '../common/request-meta.js';
import { FilesService, MEDIA_SELECT, mediaRef } from '../files/files.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import type { UploadedImage } from './upload.js';

const CATEGORY_SELECT = {
  id: true,
  parentId: true,
  name: true,
  description: true,
  sortOrder: true,
  isActive: true,
  image: { select: MEDIA_SELECT },
  _count: { select: { products: { where: { deletedAt: null } } } },
} as const;
type Row = Prisma.CategoryGetPayload<{ select: typeof CATEGORY_SELECT }>;

const view = (c: Row): CategoryView => ({
  id: c.id,
  parentId: c.parentId,
  name: c.name,
  description: c.description,
  sortOrder: c.sortOrder,
  isActive: c.isActive,
  image: mediaRef(c.image),
  productCount: c._count.products,
});

function duplicateName(err: unknown): never {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    throw new ConflictException('Aynı üst kategoride bu adda bir kategori zaten var.');
  }
  throw err;
}

/** Tenant-wide menu categories (two levels: category and sub-category). */
@Injectable()
export class CategoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
  ) {}

  async list(auth: AuthContext): Promise<CategoryView[]> {
    const tenantId = tenantOf(auth);
    const rows = await this.prisma.withTenant(tenantId, (tx) =>
      tx.category.findMany({
        where: { tenantId, deletedAt: null },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        select: CATEGORY_SELECT,
      }),
    );
    return rows.map(view);
  }

  async create(auth: AuthContext, input: z.infer<typeof categoryCreateSchema>, meta: RequestMeta) {
    assertCan(auth, 'category.edit', null);
    const tenantId = tenantOf(auth);
    return this.prisma
      .withTenant(tenantId, async (tx) => {
        if (input.parentId) await this.assertParent(tx, tenantId, input.parentId, null);
        const last = await tx.category.aggregate({
          where: { tenantId, parentId: input.parentId, deletedAt: null },
          _max: { sortOrder: true },
        });
        const row = await tx.category.create({
          data: {
            tenantId,
            parentId: input.parentId,
            name: input.name,
            description: input.description,
            isActive: input.isActive,
            sortOrder: (last._max.sortOrder ?? -1) + 1,
          },
          select: CATEGORY_SELECT,
        });
        await this.audit.record(tx, {
          tenantId,
          actorUserId: auth.userId,
          action: 'category.created',
          entityType: 'category',
          entityId: row.id,
          after: { name: row.name, parentId: row.parentId },
          meta,
        });
        return view(row);
      })
      .catch(duplicateName);
  }

  async update(
    auth: AuthContext,
    id: string,
    input: z.infer<typeof categoryUpdateSchema>,
    meta: RequestMeta,
  ) {
    assertCan(auth, 'category.edit', null);
    const tenantId = tenantOf(auth);
    return this.prisma
      .withTenant(tenantId, async (tx) => {
        const before = await this.find(tx, tenantId, id);
        if (input.parentId !== undefined && input.parentId !== before.parentId) {
          if (input.parentId) await this.assertParent(tx, tenantId, input.parentId, id);
        }
        const row = await tx.category.update({
          where: { id },
          data: {
            name: input.name,
            description: input.description,
            parentId: input.parentId,
            isActive: input.isActive,
          },
          select: CATEGORY_SELECT,
        });
        await this.audit.record(tx, {
          tenantId,
          actorUserId: auth.userId,
          action: 'category.updated',
          entityType: 'category',
          entityId: id,
          before: { name: before.name, parentId: before.parentId, isActive: before.isActive },
          after: { name: row.name, parentId: row.parentId, isActive: row.isActive },
          meta,
        });
        return view(row);
      })
      .catch(duplicateName);
  }

  /** Soft delete; refused while live products or sub-categories remain. */
  async remove(auth: AuthContext, id: string, meta: RequestMeta): Promise<void> {
    assertCan(auth, 'category.edit', null);
    const tenantId = tenantOf(auth);
    await this.prisma.withTenant(tenantId, async (tx) => {
      const row = await this.find(tx, tenantId, id);
      if (row._count.products > 0) {
        throw new ConflictException('Bu kategoride ürün var. Önce ürünleri taşıyın veya silin.');
      }
      const children = await tx.category.count({
        where: { tenantId, parentId: id, deletedAt: null },
      });
      if (children > 0) throw new ConflictException('Bu kategorinin alt kategorileri var.');
      await tx.category.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'category.deleted',
        entityType: 'category',
        entityId: id,
        before: { name: row.name },
        meta,
      });
    });
  }

  /** Sets the order of one level: all ids must be siblings under the same parent. */
  async reorder(
    auth: AuthContext,
    input: z.infer<typeof reorderSchema>,
    meta: RequestMeta,
  ): Promise<void> {
    assertCan(auth, 'category.edit', null);
    const tenantId = tenantOf(auth);
    await this.prisma.withTenant(tenantId, async (tx) => {
      const rows = await tx.category.findMany({
        where: { tenantId, id: { in: input.ids }, deletedAt: null },
        select: { id: true, parentId: true },
      });
      if (rows.length !== input.ids.length) throw new NotFoundException('Kategori bulunamadı.');
      const parent = rows[0]!.parentId;
      if (rows.some((r) => r.parentId !== parent)) {
        throw new BadRequestException(
          'Yalnızca aynı seviyedeki kategoriler birlikte sıralanabilir.',
        );
      }
      const siblings = await tx.category.count({
        where: { tenantId, parentId: parent, deletedAt: null },
      });
      if (siblings !== input.ids.length) {
        throw new BadRequestException('Sıralamada bu seviyedeki tüm kategoriler yer almalı.');
      }
      for (const [i, cid] of input.ids.entries()) {
        await tx.category.update({ where: { id: cid }, data: { sortOrder: i } });
      }
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'category.reordered',
        entityType: 'category',
        entityId: parent,
        after: { count: input.ids.length },
        meta,
      });
    });
  }

  async setImage(
    auth: AuthContext,
    id: string,
    file: UploadedImage | undefined,
    meta: RequestMeta,
  ) {
    assertCan(auth, 'category.edit', null);
    if (!file) throw new BadRequestException('Görsel dosyası seçin.');
    const tenantId = tenantOf(auth);
    await this.prisma.withTenant(tenantId, (tx) => this.find(tx, tenantId, id));
    const stored = await this.files.storeImage(tenantId, file.buffer);
    let oldKey: string | null = null;
    try {
      const result = await this.prisma.withTenant(tenantId, async (tx) => {
        const before = await this.find(tx, tenantId, id);
        oldKey = before.image?.storageKey ?? null;
        const created = await this.files.createRow(
          tx,
          tenantId,
          stored,
          'category_image',
          auth.userId,
          file.originalname,
        );
        const row = await tx.category.update({
          where: { id },
          data: { imageFileId: created.id },
          select: CATEGORY_SELECT,
        });
        if (before.image) await tx.file.delete({ where: { id: before.image.id } });
        await this.audit.record(tx, {
          tenantId,
          actorUserId: auth.userId,
          action: 'category.image_updated',
          entityType: 'category',
          entityId: id,
          after: { fileId: created.id, bytes: stored.sizeBytes },
          meta,
        });
        return view(row);
      });
      await this.files.discard(oldKey);
      return result;
    } catch (err) {
      await this.files.discard(stored.key);
      throw err;
    }
  }

  async removeImage(auth: AuthContext, id: string, meta: RequestMeta): Promise<void> {
    assertCan(auth, 'category.edit', null);
    const tenantId = tenantOf(auth);
    const key = await this.prisma.withTenant(tenantId, async (tx) => {
      const before = await this.find(tx, tenantId, id);
      if (!before.image) return null;
      await tx.category.update({ where: { id }, data: { imageFileId: null } });
      await tx.file.delete({ where: { id: before.image.id } });
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'category.image_removed',
        entityType: 'category',
        entityId: id,
        meta,
      });
      return before.image.storageKey;
    });
    await this.files.discard(key);
  }

  private async find(tx: Tx, tenantId: string, id: string) {
    const row = await tx.category.findFirst({
      where: { id, tenantId, deletedAt: null },
      select: CATEGORY_SELECT,
    });
    if (!row) throw new NotFoundException('Kategori bulunamadı.');
    return { ...row, image: row.image };
  }

  /** Two levels only: a parent must itself be top-level and not the category being edited. */
  private async assertParent(tx: Tx, tenantId: string, parentId: string, selfId: string | null) {
    if (parentId === selfId)
      throw new BadRequestException('Kategori kendisinin alt kategorisi olamaz.');
    const parent = await tx.category.findFirst({
      where: { id: parentId, tenantId, deletedAt: null },
      select: { parentId: true },
    });
    if (!parent) throw new NotFoundException('Üst kategori bulunamadı.');
    if (parent.parentId)
      throw new BadRequestException(
        'Alt kategorinin altına kategori eklenemez (en fazla iki seviye).',
      );
    if (selfId) {
      const children = await tx.category.count({
        where: { tenantId, parentId: selfId, deletedAt: null },
      });
      if (children > 0)
        throw new BadRequestException(
          'Alt kategorisi olan bir kategori başka bir kategorinin altına taşınamaz.',
        );
    }
  }
}
