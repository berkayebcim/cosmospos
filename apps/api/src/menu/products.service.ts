import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { z } from 'zod';
import type { NutritionView, Paginated, ProductDetail, ProductSummary } from '@cosmospos/types';
import type {
  productPatchSchema,
  productQuerySchema,
  productSchema,
  reorderSchema,
} from '@cosmospos/validation';
import { AuditService } from '../audit/audit.service.js';
import { assertCan, tenantOf, type AuthContext } from '../auth/auth-context.js';
import type { RequestMeta } from '../common/request-meta.js';
import { FilesService, MEDIA_SELECT, mediaRef } from '../files/files.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import type { UploadedImage } from './upload.js';

export type ProductInput = z.infer<typeof productSchema>;

const SUMMARY_SELECT = {
  id: true,
  categoryId: true,
  name: true,
  slug: true,
  basePriceMinor: true,
  taxRateBps: true,
  stationType: true,
  stockStatus: true,
  isActive: true,
  sortOrder: true,
  updatedAt: true,
  category: { select: { name: true } },
  image: { select: MEDIA_SELECT },
  _count: { select: { variants: { where: { isActive: true } } } },
  allergens: { select: { allergen: { select: { code: true } } } },
} satisfies Prisma.ProductSelect;

export const DETAIL_SELECT = {
  id: true,
  categoryId: true,
  name: true,
  slug: true,
  description: true,
  basePriceMinor: true,
  taxRateBps: true,
  weightGrams: true,
  portionLabel: true,
  servingSize: true,
  ingredientsText: true,
  prepTimeMinutes: true,
  stationType: true,
  stockStatus: true,
  isActive: true,
  sortOrder: true,
  createdAt: true,
  updatedAt: true,
  category: { select: { name: true } },
  image: { select: MEDIA_SELECT },
  variants: {
    where: { isActive: true },
    orderBy: { sortOrder: 'asc' },
    select: {
      id: true,
      name: true,
      priceMinor: true,
      weightGrams: true,
      isDefault: true,
      isActive: true,
    },
  },
  modifierGroups: { orderBy: { sortOrder: 'asc' }, select: { modifierGroupId: true } },
  allergens: { select: { presence: true, allergen: { select: { code: true } } } },
  ingredients: {
    orderBy: { sortOrder: 'asc' },
    select: { isRemovable: true, ingredient: { select: { name: true } } },
  },
  nutrition: true,
} satisfies Prisma.ProductSelect;

type SummaryRow = Prisma.ProductGetPayload<{ select: typeof SUMMARY_SELECT }>;
export type DetailRow = Prisma.ProductGetPayload<{ select: typeof DETAIL_SELECT }>;

const num = (d: Prisma.Decimal | null): number | null => (d === null ? null : Number(d));

function summary(p: SummaryRow): ProductSummary {
  return {
    id: p.id,
    categoryId: p.categoryId,
    categoryName: p.category.name,
    name: p.name,
    slug: p.slug,
    basePriceMinor: p.basePriceMinor,
    taxRateBps: p.taxRateBps,
    stationType: p.stationType,
    stockStatus: p.stockStatus,
    isActive: p.isActive,
    sortOrder: p.sortOrder,
    image: mediaRef(p.image),
    variantCount: p._count.variants,
    allergenCodes: p.allergens.map((a) => a.allergen.code).sort(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

function detail(p: DetailRow): ProductDetail {
  const n = p.nutrition;
  const nutrition: NutritionView | null = n
    ? {
        basis: n.basis,
        energyKcal: num(n.energyKcal),
        proteinG: num(n.proteinG),
        carbohydrateG: num(n.carbohydrateG),
        fatG: num(n.fatG),
        saturatedFatG: num(n.saturatedFatG),
        sugarG: num(n.sugarG),
        fiberG: num(n.fiberG),
        saltG: num(n.saltG),
      }
    : null;
  return {
    id: p.id,
    categoryId: p.categoryId,
    categoryName: p.category.name,
    name: p.name,
    slug: p.slug,
    description: p.description,
    basePriceMinor: p.basePriceMinor,
    taxRateBps: p.taxRateBps,
    weightGrams: p.weightGrams,
    portionLabel: p.portionLabel,
    servingSize: p.servingSize,
    ingredientsText: p.ingredientsText,
    prepTimeMinutes: p.prepTimeMinutes,
    stationType: p.stationType,
    stockStatus: p.stockStatus,
    isActive: p.isActive,
    sortOrder: p.sortOrder,
    image: mediaRef(p.image),
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
    variants: p.variants,
    modifierGroupIds: p.modifierGroups.map((m) => m.modifierGroupId),
    allergens: p.allergens.map((a) => ({ code: a.allergen.code, presence: a.presence })),
    ingredients: p.ingredients.map((i) => ({
      name: i.ingredient.name,
      isRemovable: i.isRemovable,
    })),
    nutrition,
  };
}

function slugConflict(err: unknown): never {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    const message = 'Bu kısa ad başka bir üründe kullanılıyor.';
    throw new ConflictException({ message, details: [{ path: 'slug', message }] });
  }
  throw err;
}

/** Tenant-wide product catalog. Price and tax changes never touch past orders (snapshots). */
@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
  ) {}

  async list(
    auth: AuthContext,
    q: z.infer<typeof productQuerySchema>,
  ): Promise<Paginated<ProductSummary>> {
    const tenantId = tenantOf(auth);
    const where: Prisma.ProductWhereInput = {
      tenantId,
      deletedAt: null,
      ...(q.categoryId ? { categoryId: q.categoryId } : {}),
      ...(q.active === undefined ? {} : { isActive: q.active }),
      ...(q.search
        ? {
            OR: [
              { name: { contains: q.search, mode: 'insensitive' } },
              { slug: { contains: q.search.toLowerCase() } },
            ],
          }
        : {}),
    };
    const [rows, total] = await this.prisma.withTenant(
      tenantId,
      async (tx) =>
        [
          await tx.product.findMany({
            where,
            orderBy: [{ category: { sortOrder: 'asc' } }, { sortOrder: 'asc' }, { name: 'asc' }],
            skip: (q.page - 1) * q.pageSize,
            take: q.pageSize,
            select: SUMMARY_SELECT,
          }),
          await tx.product.count({ where }),
        ] as const,
    );
    return { items: rows.map(summary), page: q.page, pageSize: q.pageSize, total };
  }

  async get(auth: AuthContext, id: string): Promise<ProductDetail> {
    const tenantId = tenantOf(auth);
    return detail(await this.prisma.withTenant(tenantId, (tx) => this.find(tx, tenantId, id)));
  }

  allergens() {
    return this.prisma.withSystem((tx) =>
      tx.allergen.findMany({
        orderBy: { nameTr: 'asc' },
        select: { id: true, code: true, nameTr: true, nameEn: true },
      }),
    );
  }

  async create(auth: AuthContext, input: ProductInput, meta: RequestMeta): Promise<ProductDetail> {
    assertCan(auth, 'product.edit', null);
    const tenantId = tenantOf(auth);
    return this.prisma
      .withTenant(tenantId, async (tx) => {
        await this.resolveRefs(tx, tenantId, input);
        const product = await tx.product.create({
          data: {
            tenantId,
            ...baseData(input),
            sortOrder: await nextSortOrder(tx, tenantId, input.categoryId),
          },
          select: { id: true },
        });
        await this.writeRelations(tx, tenantId, product.id, input, true);
        const row = await this.find(tx, tenantId, product.id);
        await this.audit.record(tx, {
          tenantId,
          actorUserId: auth.userId,
          action: 'product.created',
          entityType: 'product',
          entityId: row.id,
          after: {
            name: row.name,
            slug: row.slug,
            price: row.basePriceMinor,
            variants: row.variants.length,
          },
          meta,
        });
        return detail(row);
      })
      .catch(slugConflict);
  }

  async update(
    auth: AuthContext,
    id: string,
    input: ProductInput,
    meta: RequestMeta,
  ): Promise<ProductDetail> {
    assertCan(auth, 'product.edit', null);
    const tenantId = tenantOf(auth);
    return this.prisma
      .withTenant(tenantId, async (tx) => {
        const before = await this.find(tx, tenantId, id);
        await this.resolveRefs(tx, tenantId, input);
        const moved = before.categoryId !== input.categoryId;
        await tx.product.update({
          where: { id },
          data: {
            ...baseData(input),
            ...(moved ? { sortOrder: await nextSortOrder(tx, tenantId, input.categoryId) } : {}),
          },
        });
        await this.writeRelations(tx, tenantId, id, input, false);
        const row = await this.find(tx, tenantId, id);
        await this.audit.record(tx, {
          tenantId,
          actorUserId: auth.userId,
          action: 'product.updated',
          entityType: 'product',
          entityId: id,
          before: priceTrail(before),
          after: priceTrail(row),
          meta,
        });
        return detail(row);
      })
      .catch(slugConflict);
  }

  async patch(
    auth: AuthContext,
    id: string,
    input: z.infer<typeof productPatchSchema>,
    meta: RequestMeta,
  ): Promise<ProductDetail> {
    assertCan(auth, 'product.edit', null);
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const before = await this.find(tx, tenantId, id);
      const moved = input.categoryId !== undefined && input.categoryId !== before.categoryId;
      if (moved) await this.assertCategory(tx, tenantId, input.categoryId!);
      await tx.product.update({
        where: { id },
        data: {
          ...input,
          ...(moved ? { sortOrder: await nextSortOrder(tx, tenantId, input.categoryId!) } : {}),
        },
      });
      const row = await this.find(tx, tenantId, id);
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'product.updated',
        entityType: 'product',
        entityId: id,
        before: {
          isActive: before.isActive,
          stockStatus: before.stockStatus,
          categoryId: before.categoryId,
        },
        after: input,
        meta,
      });
      return detail(row);
    });
  }

  /** Soft delete: order history keeps its product reference; the slug is freed. */
  async remove(auth: AuthContext, id: string, meta: RequestMeta): Promise<void> {
    assertCan(auth, 'product.edit', null);
    const tenantId = tenantOf(auth);
    await this.prisma.withTenant(tenantId, async (tx) => {
      const row = await this.find(tx, tenantId, id);
      await tx.product.update({
        where: { id },
        data: {
          deletedAt: new Date(),
          isActive: false,
          slug: `${row.slug}--silindi-${randomBytes(4).toString('hex')}`,
        },
      });
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'product.deleted',
        entityType: 'product',
        entityId: id,
        before: { name: row.name, slug: row.slug },
        meta,
      });
    });
  }

  async reorder(
    auth: AuthContext,
    input: z.infer<typeof reorderSchema>,
    meta: RequestMeta,
  ): Promise<void> {
    assertCan(auth, 'product.edit', null);
    const tenantId = tenantOf(auth);
    await this.prisma.withTenant(tenantId, async (tx) => {
      const rows = await tx.product.findMany({
        where: { tenantId, id: { in: input.ids }, deletedAt: null },
        select: { categoryId: true },
      });
      if (rows.length !== input.ids.length) throw new NotFoundException('Ürün bulunamadı.');
      const categoryId = rows[0]!.categoryId;
      if (rows.some((r) => r.categoryId !== categoryId)) {
        throw new BadRequestException('Yalnızca aynı kategorideki ürünler birlikte sıralanabilir.');
      }
      const count = await tx.product.count({ where: { tenantId, categoryId, deletedAt: null } });
      if (count !== input.ids.length) {
        throw new BadRequestException('Sıralamada kategorideki tüm ürünler yer almalı.');
      }
      for (const [i, pid] of input.ids.entries()) {
        await tx.product.update({ where: { id: pid }, data: { sortOrder: i } });
      }
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'product.reordered',
        entityType: 'category',
        entityId: categoryId,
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
  ): Promise<ProductDetail> {
    assertCan(auth, 'product.edit', null);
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
          'product_image',
          auth.userId,
          file.originalname,
        );
        await tx.product.update({ where: { id }, data: { imageFileId: created.id } });
        if (before.image) await tx.file.delete({ where: { id: before.image.id } });
        await this.audit.record(tx, {
          tenantId,
          actorUserId: auth.userId,
          action: 'product.image_updated',
          entityType: 'product',
          entityId: id,
          after: { fileId: created.id, bytes: stored.sizeBytes, width: stored.width },
          meta,
        });
        return detail(await this.find(tx, tenantId, id));
      });
      await this.files.discard(oldKey);
      return result;
    } catch (err) {
      await this.files.discard(stored.key);
      throw err;
    }
  }

  async removeImage(auth: AuthContext, id: string, meta: RequestMeta): Promise<void> {
    assertCan(auth, 'product.edit', null);
    const tenantId = tenantOf(auth);
    const key = await this.prisma.withTenant(tenantId, async (tx) => {
      const before = await this.find(tx, tenantId, id);
      if (!before.image) return null;
      await tx.product.update({ where: { id }, data: { imageFileId: null } });
      await tx.file.delete({ where: { id: before.image.id } });
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'product.image_removed',
        entityType: 'product',
        entityId: id,
        meta,
      });
      return before.image.storageKey;
    });
    await this.files.discard(key);
  }

  // --- shared with the CSV importer ------------------------------------------------

  async assertCategory(tx: Tx, tenantId: string, categoryId: string): Promise<void> {
    const c = await tx.category.findFirst({
      where: { id: categoryId, tenantId, deletedAt: null },
      select: { id: true },
    });
    if (!c) {
      const message = 'Kategori bulunamadı.';
      throw new NotFoundException({ message, details: [{ path: 'categoryId', message }] });
    }
  }

  async writeAllergens(tx: Tx, productId: string, list: ProductInput['allergens']) {
    await tx.productAllergen.deleteMany({ where: { productId } });
    if (!list.length) return;
    const rows = await tx.allergen.findMany({
      where: { code: { in: list.map((a) => a.code) } },
      select: { id: true, code: true },
    });
    const ids = new Map(rows.map((a) => [a.code, a.id]));
    if (ids.size !== list.length) {
      const message = 'Bilinmeyen alerjen kodu.';
      throw new BadRequestException({ message, details: [{ path: 'allergens', message }] });
    }
    await tx.productAllergen.createMany({
      data: list.map((a) => ({ productId, allergenId: ids.get(a.code)!, presence: a.presence })),
    });
  }

  // --- internals --------------------------------------------------------------------

  private async resolveRefs(tx: Tx, tenantId: string, input: ProductInput): Promise<void> {
    await this.assertCategory(tx, tenantId, input.categoryId);
    if (input.modifierGroupIds.length) {
      const found = await tx.modifierGroup.count({
        where: { tenantId, id: { in: input.modifierGroupIds } },
      });
      if (found !== input.modifierGroupIds.length) {
        const message = 'Ekstra grubu bulunamadı.';
        throw new NotFoundException({ message, details: [{ path: 'modifierGroupIds', message }] });
      }
    }
  }

  private async writeRelations(
    tx: Tx,
    tenantId: string,
    productId: string,
    input: ProductInput,
    isNew: boolean,
  ) {
    await this.syncVariants(tx, tenantId, productId, input.variants, isNew);

    await tx.productModifierGroup.deleteMany({ where: { productId } });
    if (input.modifierGroupIds.length) {
      await tx.productModifierGroup.createMany({
        data: input.modifierGroupIds.map((modifierGroupId, sortOrder) => ({
          productId,
          modifierGroupId,
          sortOrder,
        })),
      });
    }

    await this.writeAllergens(tx, productId, input.allergens);

    await tx.productIngredient.deleteMany({ where: { productId } });
    for (const [sortOrder, ing] of input.ingredients.entries()) {
      const ingredient = await tx.ingredient.upsert({
        where: { tenantId_name: { tenantId, name: ing.name } },
        create: { tenantId, name: ing.name },
        update: {},
        select: { id: true },
      });
      await tx.productIngredient.create({
        data: { productId, ingredientId: ingredient.id, isRemovable: ing.isRemovable, sortOrder },
      });
    }

    if (input.nutrition) {
      const n = input.nutrition;
      await tx.nutritionFact.upsert({
        where: { productId },
        create: { productId, ...n },
        update: n,
      });
    } else {
      await tx.nutritionFact.deleteMany({ where: { productId } });
    }
  }

  /**
   * Variants keep their id when edited. A removed variant that was already
   * ordered (or has a recipe) is archived — deactivated and renamed — so its
   * name can be reused while order history stays intact.
   */
  private async syncVariants(
    tx: Tx,
    tenantId: string,
    productId: string,
    items: ProductInput['variants'],
    isNew: boolean,
  ) {
    const existing = isNew
      ? []
      : await tx.productVariant.findMany({
          where: { productId, isActive: true },
          select: { id: true, name: true },
        });
    const existingIds = new Set(existing.map((v) => v.id));
    const keep = new Set(items.flatMap((v) => (v.id ? [v.id] : [])));
    for (const id of keep) {
      if (!existingIds.has(id)) throw new NotFoundException('Varyant bu ürüne ait değil.');
    }
    // Partial unique index: one default per product — clear first, set last.
    await tx.productVariant.updateMany({ where: { productId }, data: { isDefault: false } });
    for (const old of existing.filter((v) => !keep.has(v.id))) {
      const used =
        (await tx.orderItem.count({ where: { variantId: old.id } })) +
        (await tx.recipe.count({ where: { variantId: old.id } }));
      if (used > 0) {
        await tx.productVariant.update({
          where: { id: old.id },
          data: {
            isActive: false,
            name: `${old.name.slice(0, 60)} · arşiv ${randomBytes(3).toString('hex')}`,
          },
        });
      } else {
        await tx.productVariant.delete({ where: { id: old.id } });
      }
    }
    // Two passes avoid unique-name collisions when variants swap names.
    const placeholders = items.filter((v) => v.id);
    for (const v of placeholders) {
      await tx.productVariant.update({
        where: { id: v.id },
        data: { name: `~${randomBytes(6).toString('hex')}` },
      });
    }
    for (const [sortOrder, v] of items.entries()) {
      const data = {
        name: v.name,
        priceMinor: v.priceMinor,
        weightGrams: v.weightGrams,
        isActive: v.isActive,
        isDefault: v.isDefault,
        sortOrder,
      };
      if (v.id) await tx.productVariant.update({ where: { id: v.id }, data });
      else await tx.productVariant.create({ data: { ...data, tenantId, productId } });
    }
  }

  private async find(tx: Tx, tenantId: string, id: string) {
    const row = await tx.product.findFirst({
      where: { id, tenantId, deletedAt: null },
      select: DETAIL_SELECT,
    });
    if (!row) throw new NotFoundException('Ürün bulunamadı.');
    return row;
  }
}

export function baseData(input: ProductInput) {
  return {
    categoryId: input.categoryId,
    name: input.name,
    slug: input.slug,
    description: input.description,
    basePriceMinor: input.basePriceMinor,
    taxRateBps: input.taxRateBps,
    weightGrams: input.weightGrams,
    portionLabel: input.portionLabel,
    servingSize: input.servingSize,
    ingredientsText: input.ingredientsText,
    prepTimeMinutes: input.prepTimeMinutes,
    stationType: input.stationType,
    stockStatus: input.stockStatus,
    isActive: input.isActive,
  };
}

export async function nextSortOrder(tx: Tx, tenantId: string, categoryId: string) {
  const last = await tx.product.aggregate({
    where: { tenantId, categoryId, deletedAt: null },
    _max: { sortOrder: true },
  });
  return (last._max.sortOrder ?? -1) + 1;
}

function priceTrail(p: DetailRow) {
  return {
    name: p.name,
    price: p.basePriceMinor,
    taxRateBps: p.taxRateBps,
    isActive: p.isActive,
    variants: p.variants.map((v) => [v.name, v.priceMinor]),
  };
}
