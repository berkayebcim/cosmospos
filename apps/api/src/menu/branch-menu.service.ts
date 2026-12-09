import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { z } from 'zod';
import type { BranchMenu, BranchMenuProduct } from '@cosmospos/types';
import type { branchProductUpdateSchema } from '@cosmospos/validation';
import { AuditService } from '../audit/audit.service.js';
import { assertBranchAccess, assertCan, tenantOf, type AuthContext } from '../auth/auth-context.js';
import type { RequestMeta } from '../common/request-meta.js';
import { MEDIA_SELECT, mediaRef } from '../files/files.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

/**
 * Branch-level availability, price override and stock status. A missing
 * branch_products row means "available at the base price, in stock".
 */
@Injectable()
export class BranchMenuService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async get(auth: AuthContext, branchId: string): Promise<BranchMenu> {
    assertBranchAccess(auth, branchId);
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const branch = await tx.branch.findFirst({
        where: { id: branchId, tenantId, deletedAt: null },
        select: { id: true, name: true, currency: true },
      });
      if (!branch) throw new NotFoundException('Şube bulunamadı.');
      const categories = await tx.category.findMany({
        where: { tenantId, deletedAt: null },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        select: {
          id: true,
          parentId: true,
          name: true,
          isActive: true,
          products: {
            where: { deletedAt: null },
            orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
            select: {
              id: true,
              name: true,
              basePriceMinor: true,
              isActive: true,
              image: { select: MEDIA_SELECT },
              _count: { select: { variants: { where: { isActive: true } } } },
              branchProducts: {
                where: { branchId },
                select: { isAvailable: true, priceOverrideMinor: true, stockStatus: true },
              },
            },
          },
        },
      });
      return {
        branch,
        categories: categories.map((c) => ({
          id: c.id,
          parentId: c.parentId,
          name: c.name,
          isActive: c.isActive,
          products: c.products.map((p): BranchMenuProduct => {
            const bp = p.branchProducts[0];
            return {
              id: p.id,
              name: p.name,
              basePriceMinor: p.basePriceMinor,
              hasVariants: p._count.variants > 0,
              isActive: p.isActive,
              image: mediaRef(p.image),
              isAvailable: bp?.isAvailable ?? true,
              priceOverrideMinor: bp?.priceOverrideMinor ?? null,
              stockStatus: bp?.stockStatus ?? 'in_stock',
            };
          }),
        })),
      };
    });
  }

  async update(
    auth: AuthContext,
    branchId: string,
    productId: string,
    input: z.infer<typeof branchProductUpdateSchema>,
    meta: RequestMeta,
  ): Promise<BranchMenuProduct> {
    assertCan(auth, 'product.edit', branchId);
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const branch = await tx.branch.findFirst({
        where: { id: branchId, tenantId, deletedAt: null },
        select: { id: true },
      });
      if (!branch) throw new NotFoundException('Şube bulunamadı.');
      const product = await tx.product.findFirst({
        where: { id: productId, tenantId, deletedAt: null },
        select: {
          id: true,
          name: true,
          basePriceMinor: true,
          isActive: true,
          image: { select: MEDIA_SELECT },
          _count: { select: { variants: { where: { isActive: true } } } },
        },
      });
      if (!product) throw new NotFoundException('Ürün bulunamadı.');
      const hasVariants = product._count.variants > 0;
      if (
        hasVariants &&
        input.priceOverrideMinor !== undefined &&
        input.priceOverrideMinor !== null
      ) {
        const message =
          'Varyantlı ürünlerde şube fiyatı tanımlanamaz; fiyatlar varyantlardan gelir.';
        throw new BadRequestException({
          message,
          details: [{ path: 'priceOverrideMinor', message }],
        });
      }
      const before = await tx.branchProduct.findUnique({
        where: { branchId_productId: { branchId, productId } },
        select: { isAvailable: true, priceOverrideMinor: true, stockStatus: true },
      });
      const row = await tx.branchProduct.upsert({
        where: { branchId_productId: { branchId, productId } },
        create: { tenantId, branchId, productId, ...input },
        update: input,
        select: { isAvailable: true, priceOverrideMinor: true, stockStatus: true },
      });
      await this.audit.record(tx, {
        tenantId,
        branchId,
        actorUserId: auth.userId,
        action: 'branch_product.updated',
        entityType: 'product',
        entityId: productId,
        before: before ?? { isAvailable: true, priceOverrideMinor: null, stockStatus: 'in_stock' },
        after: row,
        meta,
      });
      return {
        id: product.id,
        name: product.name,
        basePriceMinor: product.basePriceMinor,
        hasVariants,
        isActive: product.isActive,
        image: mediaRef(product.image),
        ...row,
      };
    });
  }
}
