import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { z } from 'zod';
import type {
  BranchStock,
  BranchStockRow,
  InventoryItemView,
  NutrientValues,
  Paginated,
  RecipeNutritionView,
  RecipeDetail,
  RecipeOverviewRow,
  StockLevel,
  StockMovementView,
  SupplierView,
} from '@cosmospos/types';
import type {
  inventoryItemSchema,
  inventoryListQuerySchema,
  recipeSaveSchema,
  stockMovementCreateSchema,
  stockMovementQuerySchema,
  stockQuerySchema,
  stockTransferSchema,
  supplierSchema,
} from '@cosmospos/validation';
import { AuditService } from '../audit/audit.service.js';
import {
  assertBranchAccess,
  assertCan,
  canAccessBranch,
  tenantOf,
  type AuthContext,
} from '../auth/auth-context.js';
import type { RequestMeta } from '../common/request-meta.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import { computeRecipeNutrition, mergeAllergens, NUTRIENT_KEYS } from './recipe-nutrition.js';
import { applyMovements, lockStock, q3, toNumber } from './stock-flow.js';

type SupplierInput = z.infer<typeof supplierSchema>;
type ItemInput = z.infer<typeof inventoryItemSchema>;

type NutritionRow = Record<(typeof NUTRIENT_KEYS)[number], Prisma.Decimal | null>;
function nutrientValues(row: NutritionRow | null): NutrientValues | null {
  if (!row) return null;
  const out = {} as NutrientValues;
  for (const k of NUTRIENT_KEYS) out[k] = row[k] === null ? null : toNumber(row[k]);
  return out;
}
type MovementBody = z.infer<typeof stockMovementCreateSchema>;
type TransferBody = z.infer<typeof stockTransferSchema>;
type RecipeBody = z.infer<typeof recipeSaveSchema>;

const isUnique = (err: unknown) =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';

export function stockLevel(quantity: number, minimum: number): StockLevel {
  if (quantity <= 0) return 'out';
  if (minimum > 0 && quantity <= minimum) return 'low';
  return 'ok';
}

const MOVEMENT_LABEL: Record<string, string> = {
  purchase_in: 'stock.purchase',
  waste: 'stock.waste',
  manual_adjustment: 'stock.adjusted',
  count: 'stock.counted',
};

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // --- suppliers ---------------------------------------------------------------------------

  async suppliers(auth: AuthContext): Promise<SupplierView[]> {
    assertCan(auth, 'stock.view');
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const rows = await tx.supplier.findMany({
        where: { tenantId },
        orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
        include: { _count: { select: { inventoryItems: true } } },
      });
      return rows.map((s) => ({
        id: s.id,
        name: s.name,
        contactName: s.contactName,
        phone: s.phone,
        email: s.email,
        taxNumber: s.taxNumber,
        notes: s.notes,
        isActive: s.isActive,
        itemCount: s._count.inventoryItems,
      }));
    });
  }

  async saveSupplier(
    auth: AuthContext,
    id: string | null,
    input: SupplierInput,
    meta: RequestMeta,
  ): Promise<SupplierView> {
    assertCan(auth, 'supplier.manage', null);
    const tenantId = tenantOf(auth);
    try {
      await this.prisma.withTenant(tenantId, async (tx) => {
        const before = id ? await tx.supplier.findFirst({ where: { id, tenantId } }) : null;
        if (id && !before) throw new NotFoundException('Tedarikçi bulunamadı.');
        const saved = id
          ? await tx.supplier.update({ where: { id }, data: input })
          : await tx.supplier.create({ data: { tenantId, ...input } });
        await this.audit.record(tx, {
          tenantId,
          actorUserId: auth.userId,
          action: id ? 'supplier.updated' : 'supplier.created',
          entityType: 'supplier',
          entityId: saved.id,
          before: before ? { name: before.name, isActive: before.isActive } : undefined,
          after: { name: saved.name, isActive: saved.isActive },
          meta,
        });
        id = saved.id;
      });
    } catch (err) {
      if (isUnique(err)) throw new ConflictException('Bu adla bir tedarikçi zaten var.');
      throw err;
    }
    return (await this.suppliers(auth)).find((s) => s.id === id)!;
  }

  // --- stock cards -------------------------------------------------------------------------

  async items(
    auth: AuthContext,
    q: z.infer<typeof inventoryListQuerySchema>,
  ): Promise<InventoryItemView[]> {
    assertCan(auth, 'stock.view');
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const rows = await tx.inventoryItem.findMany({
        where: {
          tenantId,
          ...(q.includeInactive ? {} : { isActive: true }),
          ...(q.search ? { name: { contains: q.search, mode: 'insensitive' } } : {}),
        },
        orderBy: { name: 'asc' },
        include: {
          supplier: { select: { id: true, name: true } },
          recipeItems: { select: { recipe: { select: { productId: true } } } },
          nutrition: true,
          allergens: { select: { presence: true, allergen: { select: { code: true } } } },
        },
      });
      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        sku: r.sku,
        unit: r.unit,
        unitCostMinor: r.unitCostMinor,
        supplier: r.supplier,
        isActive: r.isActive,
        recipeCount: new Set(r.recipeItems.map((x) => x.recipe.productId)).size,
        nutrition: nutrientValues(r.nutrition),
        allergens: r.allergens.map((a) => ({ code: a.allergen.code, presence: a.presence })),
      }));
    });
  }

  async saveItem(
    auth: AuthContext,
    id: string | null,
    input: ItemInput,
    meta: RequestMeta,
  ): Promise<InventoryItemView> {
    assertCan(auth, 'stock.manage', null);
    const tenantId = tenantOf(auth);
    try {
      await this.prisma.withTenant(tenantId, async (tx) => {
        if (input.supplierId) {
          const s = await tx.supplier.findFirst({ where: { id: input.supplierId, tenantId } });
          if (!s) throw new BadRequestException('Tedarikçi bulunamadı.');
        }
        const before = id ? await tx.inventoryItem.findFirst({ where: { id, tenantId } }) : null;
        if (id && !before) throw new NotFoundException('Stok kartı bulunamadı.');
        if (before && before.unit !== input.unit) {
          const used =
            (await tx.stockMovement.count({ where: { inventoryItemId: before.id } })) +
            (await tx.recipeItem.count({ where: { inventoryItemId: before.id } }));
          if (used > 0) {
            throw new ConflictException(
              'Hareketi veya reçetesi olan kartın birimi değiştirilemez; yeni bir kart açın.',
            );
          }
        }
        const { nutrition, allergens, ...fields } = input;
        const saved = id
          ? await tx.inventoryItem.update({ where: { id }, data: fields })
          : await tx.inventoryItem.create({ data: { tenantId, ...fields } });
        if (nutrition === null) {
          await tx.inventoryNutrition.deleteMany({ where: { inventoryItemId: saved.id } });
        } else if (nutrition) {
          await tx.inventoryNutrition.upsert({
            where: { inventoryItemId: saved.id },
            create: { inventoryItemId: saved.id, tenantId, ...nutrition },
            update: nutrition,
          });
        }
        if (allergens) {
          const known = await tx.allergen.findMany({
            where: { code: { in: allergens.map((a) => a.code) } },
            select: { id: true, code: true },
          });
          const unknown = allergens.find((a) => !known.some((k) => k.code === a.code));
          if (unknown) {
            const message = `Bilinmeyen alerjen: ${unknown.code}`;
            throw new BadRequestException({ message, details: [{ path: 'allergens', message }] });
          }
          await tx.inventoryItemAllergen.deleteMany({ where: { inventoryItemId: saved.id } });
          if (allergens.length) {
            await tx.inventoryItemAllergen.createMany({
              data: allergens.map((a) => ({
                inventoryItemId: saved.id,
                tenantId,
                allergenId: known.find((k) => k.code === a.code)!.id,
                presence: a.presence,
              })),
            });
          }
        }
        await this.audit.record(tx, {
          tenantId,
          actorUserId: auth.userId,
          action: id ? 'inventory_item.updated' : 'inventory_item.created',
          entityType: 'inventory_item',
          entityId: saved.id,
          before: before
            ? { name: before.name, unit: before.unit, unitCostMinor: before.unitCostMinor }
            : undefined,
          after: { name: saved.name, unit: saved.unit, unitCostMinor: saved.unitCostMinor },
          meta,
        });
        id = saved.id;
      });
    } catch (err) {
      if (isUnique(err)) throw new ConflictException('Bu adla bir stok kartı zaten var.');
      throw err;
    }
    return (await this.items(auth, { includeInactive: true })).find((i) => i.id === id)!;
  }

  // --- branch stock ------------------------------------------------------------------------

  async branchStock(
    auth: AuthContext,
    branchId: string,
    q: z.infer<typeof stockQuerySchema>,
  ): Promise<BranchStock> {
    assertBranchAccess(auth, branchId);
    assertCan(auth, 'stock.view', branchId);
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const branch = await this.branch(tx, tenantId, branchId);
      const rows = await this.rows(tx, tenantId, branchId, null, q.search);
      const filtered = q.filter === 'all' ? rows : rows.filter((r) => r.level === q.filter);
      return {
        rows: filtered,
        totals: {
          items: rows.length,
          low: rows.filter((r) => r.level === 'low').length,
          out: rows.filter((r) => r.level === 'out').length,
          valueMinor: rows.reduce((s, r) => s + r.valueMinor, 0),
        },
        deduction: branch.stockDeduction,
      };
    });
  }

  async setMinimum(
    auth: AuthContext,
    branchId: string,
    inventoryItemId: string,
    minimumQuantity: number,
    meta: RequestMeta,
  ): Promise<BranchStockRow> {
    assertBranchAccess(auth, branchId);
    assertCan(auth, 'stock.manage', branchId);
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      await this.branch(tx, tenantId, branchId);
      await this.item(tx, tenantId, inventoryItemId);
      await lockStock(tx, tenantId, branchId, inventoryItemId);
      const before = await tx.inventoryStock.findUniqueOrThrow({
        where: { branchId_inventoryItemId: { branchId, inventoryItemId } },
      });
      await tx.inventoryStock.update({
        where: { branchId_inventoryItemId: { branchId, inventoryItemId } },
        data: { minimumQuantity: new Prisma.Decimal(q3(minimumQuantity)) },
      });
      await this.audit.record(tx, {
        tenantId,
        branchId,
        actorUserId: auth.userId,
        action: 'stock.minimum_set',
        entityType: 'inventory_item',
        entityId: inventoryItemId,
        before: { minimumQuantity: toNumber(before.minimumQuantity) },
        after: { minimumQuantity: q3(minimumQuantity) },
        meta,
      });
      return (await this.rows(tx, tenantId, branchId, inventoryItemId))[0]!;
    });
  }

  /** Supply delivery, waste, manual correction or count. Idempotent per key. */
  async createMovement(
    auth: AuthContext,
    branchId: string,
    body: MovementBody,
    meta: RequestMeta,
  ): Promise<BranchStockRow> {
    assertBranchAccess(auth, branchId);
    assertCan(auth, 'stock.manage', branchId);
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      await this.branch(tx, tenantId, branchId);
      const item = await this.item(tx, tenantId, body.inventoryItemId);
      const current = await lockStock(tx, tenantId, branchId, item.id);
      const replay = await tx.stockMovement.count({
        where: { correlationId: body.idempotencyKey, branchId, inventoryItemId: item.id },
      });
      if (replay === 0) {
        if (!item.isActive && body.type === 'purchase_in') {
          throw new ConflictException('Pasif stok kartına giriş yapılamaz.');
        }
        let quantity: number;
        let type: 'purchase_in' | 'waste' | 'manual_adjustment' | 'count_adjustment';
        let note = body.note ?? null;
        let cost: number | null = item.unitCostMinor;
        switch (body.type) {
          case 'purchase_in':
            type = 'purchase_in';
            quantity = body.quantity;
            if (body.unitCostMinor !== null) {
              cost = body.unitCostMinor;
              await tx.inventoryItem.update({
                where: { id: item.id },
                data: { unitCostMinor: body.unitCostMinor },
              });
            }
            break;
          case 'waste':
            type = 'waste';
            quantity = -body.quantity;
            break;
          case 'manual_adjustment':
            type = 'manual_adjustment';
            quantity = body.quantity;
            break;
          case 'count':
            type = 'count_adjustment';
            quantity = q3(body.countedQuantity - current);
            note = `Sayım: ${body.countedQuantity}${note ? ` · ${note}` : ''}`.slice(0, 280);
            break;
        }
        if (quantity !== 0) {
          await applyMovements(tx, tenantId, branchId, auth.userId, [
            {
              inventoryItemId: item.id,
              type,
              quantity,
              unitCostMinor: cost,
              correlationId: body.idempotencyKey,
              note,
            },
          ]);
        }
        await this.audit.record(tx, {
          tenantId,
          branchId,
          actorUserId: auth.userId,
          action: MOVEMENT_LABEL[body.type]!,
          entityType: 'inventory_item',
          entityId: item.id,
          before: { quantity: current },
          after: { quantity: q3(current + quantity), change: quantity, unitCostMinor: cost, note },
          meta,
        });
      }
      return (await this.rows(tx, tenantId, branchId, item.id))[0]!;
    });
  }

  /** Moves stock between two branches of the business; both legs share one key. */
  async transfer(
    auth: AuthContext,
    branchId: string,
    body: TransferBody,
    meta: RequestMeta,
  ): Promise<BranchStockRow> {
    assertBranchAccess(auth, branchId);
    assertCan(auth, 'stock.manage', branchId);
    if (body.toBranchId === branchId) throw new BadRequestException('Hedef şube aynı olamaz.');
    if (!canAccessBranch(auth, body.toBranchId)) throw new NotFoundException('Şube bulunamadı.');
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      await this.branch(tx, tenantId, branchId);
      const target = await this.branch(tx, tenantId, body.toBranchId);
      const source = await this.branch(tx, tenantId, branchId);
      const item = await this.item(tx, tenantId, body.inventoryItemId);
      // Lock both balances in a stable order (branch id) to avoid deadlocks.
      const locked = new Map<string, number>();
      for (const b of [branchId, body.toBranchId].sort()) {
        locked.set(b, await lockStock(tx, tenantId, b, item.id));
      }
      const replay = await tx.stockMovement.count({
        where: { correlationId: body.idempotencyKey, inventoryItemId: item.id },
      });
      if (replay === 0) {
        const available = locked.get(branchId)!;
        if (available < body.quantity) {
          throw new ConflictException(`Yetersiz stok: şubede ${available} ${item.unit} var.`);
        }
        const common = {
          inventoryItemId: item.id,
          unitCostMinor: item.unitCostMinor,
          correlationId: body.idempotencyKey,
        };
        await applyMovements(tx, tenantId, branchId, auth.userId, [
          {
            ...common,
            type: 'transfer_out',
            quantity: -body.quantity,
            note: body.note ?? `→ ${target.name}`,
          },
        ]);
        await applyMovements(tx, tenantId, body.toBranchId, auth.userId, [
          {
            ...common,
            type: 'transfer_in',
            quantity: body.quantity,
            note: body.note ?? `← ${source.name}`,
          },
        ]);
        await this.audit.record(tx, {
          tenantId,
          branchId,
          actorUserId: auth.userId,
          action: 'stock.transferred',
          entityType: 'inventory_item',
          entityId: item.id,
          after: { toBranchId: body.toBranchId, quantity: body.quantity },
          meta,
        });
      }
      return (await this.rows(tx, tenantId, branchId, item.id))[0]!;
    });
  }

  async movements(
    auth: AuthContext,
    branchId: string,
    q: z.infer<typeof stockMovementQuerySchema>,
  ): Promise<Paginated<StockMovementView>> {
    assertBranchAccess(auth, branchId);
    assertCan(auth, 'stock.view', branchId);
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      await this.branch(tx, tenantId, branchId);
      const where: Prisma.StockMovementWhereInput = {
        branchId,
        ...(q.inventoryItemId ? { inventoryItemId: q.inventoryItemId } : {}),
        ...(q.type ? { type: q.type } : {}),
      };
      const [total, rows] = await Promise.all([
        tx.stockMovement.count({ where }),
        tx.stockMovement.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip: (q.page - 1) * q.pageSize,
          take: q.pageSize,
          include: {
            inventoryItem: { select: { id: true, name: true, unit: true } },
            orderItem: {
              select: { productName: true, order: { select: { id: true, orderNumber: true } } },
            },
          },
        }),
      ]);
      const transferKeys = rows
        .filter((r) => r.type === 'transfer_in' || r.type === 'transfer_out')
        .map((r) => r.correlationId!)
        .filter(Boolean);
      const legs = transferKeys.length
        ? await tx.stockMovement.findMany({
            where: { correlationId: { in: transferKeys }, branchId: { not: branchId } },
            select: {
              correlationId: true,
              inventoryItemId: true,
              branch: { select: { name: true } },
            },
          })
        : [];
      const userIds = [...new Set(rows.map((r) => r.createdById).filter((x): x is string => !!x))];
      const users = userIds.length
        ? await tx.user.findMany({
            where: { id: { in: userIds } },
            select: { id: true, fullName: true },
          })
        : [];
      return {
        items: rows.map((r) => ({
          id: r.id,
          type: r.type,
          inventoryItem: r.inventoryItem,
          quantity: toNumber(r.quantity),
          unitCostMinor: r.unitCostMinor,
          note: r.note,
          order: r.orderItem
            ? {
                id: r.orderItem.order.id,
                orderNumber: r.orderItem.order.orderNumber,
                productName: r.orderItem.productName,
              }
            : null,
          counterpartBranch:
            legs.find(
              (l) => l.correlationId === r.correlationId && l.inventoryItemId === r.inventoryItemId,
            )?.branch.name ?? null,
          createdBy: users.find((u) => u.id === r.createdById)?.fullName ?? null,
          createdAt: r.createdAt.toISOString(),
        })),
        total,
        page: q.page,
        pageSize: q.pageSize,
      };
    });
  }

  // --- recipes -----------------------------------------------------------------------------

  async recipes(auth: AuthContext): Promise<RecipeOverviewRow[]> {
    assertCan(auth, 'stock.view');
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const products = await tx.product.findMany({
        where: { tenantId, deletedAt: null },
        orderBy: [{ category: { sortOrder: 'asc' } }, { sortOrder: 'asc' }, { name: 'asc' }],
        select: {
          id: true,
          name: true,
          basePriceMinor: true,
          category: { select: { name: true } },
          variants: {
            where: { isActive: true },
            orderBy: { sortOrder: 'asc' },
            select: { id: true, name: true },
          },
          recipes: {
            select: {
              variantId: true,
              items: {
                select: { quantity: true, inventoryItem: { select: { unitCostMinor: true } } },
              },
            },
          },
        },
      });
      return products.map((p) => ({
        productId: p.id,
        name: p.name,
        category: p.category.name,
        variants: p.variants,
        priceMinor: p.basePriceMinor,
        recipes: p.recipes.map((r) => ({
          variantId: r.variantId,
          itemCount: r.items.length,
          costMinor: Math.round(
            r.items.reduce((s, i) => s + toNumber(i.quantity) * i.inventoryItem.unitCostMinor, 0),
          ),
        })),
      }));
    });
  }

  // --- recipe nutrition -------------------------------------------------------------------

  private async computeNutrition(
    tx: Tx,
    tenantId: string,
    productId: string,
    variantId: string | null,
  ): Promise<RecipeNutritionView> {
    const product = await tx.product.findFirst({
      where: { id: productId, tenantId, deletedAt: null },
      select: { id: true },
    });
    if (!product) throw new NotFoundException('Ürün bulunamadı.');
    // Variant recipe first, then the product's base recipe.
    const recipe =
      (variantId
        ? await tx.recipe.findFirst({ where: { productId, variantId }, select: { id: true } })
        : null) ??
      (await tx.recipe.findFirst({
        where: { productId, variantId: null },
        select: { id: true },
      })) ??
      // No base recipe: fall back to the first variant's recipe (e.g. "Küçük boy").
      (!variantId
        ? await tx.recipe.findFirst({
            where: { productId },
            orderBy: { variant: { sortOrder: 'asc' } },
            select: { id: true },
          })
        : null);
    const items = recipe
      ? await tx.recipeItem.findMany({
          where: { recipeId: recipe.id },
          select: {
            quantity: true,
            inventoryItem: {
              select: {
                name: true,
                unit: true,
                unitCostMinor: true,
                nutrition: true,
                allergens: {
                  select: { presence: true, allergen: { select: { code: true, nameTr: true } } },
                },
              },
            },
          },
        })
      : [];
    const calc = computeRecipeNutrition(
      items.map((i) => ({
        name: i.inventoryItem.name,
        unit: i.inventoryItem.unit,
        quantity: toNumber(i.quantity),
        nutrition: nutrientValues(i.inventoryItem.nutrition),
      })),
    );
    const names = new Map(
      items.flatMap((i) =>
        i.inventoryItem.allergens.map((a) => [a.allergen.code, a.allergen.nameTr]),
      ),
    );
    const allergens = mergeAllergens(
      items.map((i) =>
        i.inventoryItem.allergens.map((a) => ({ code: a.allergen.code, presence: a.presence })),
      ),
    ).map((a) => ({ ...a, name: names.get(a.code) ?? a.code }));
    return {
      recipeFound: !!recipe,
      nutrition: calc.nutrition,
      allergens,
      missing: calc.missing,
      weightG: calc.weightG,
      costMinor: Math.round(
        items.reduce((sum, i) => sum + toNumber(i.quantity) * i.inventoryItem.unitCostMinor, 0),
      ),
    };
  }

  async recipeNutrition(
    auth: AuthContext,
    productId: string,
    variantId: string | null,
  ): Promise<RecipeNutritionView> {
    assertCan(auth, 'stock.view');
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, (tx) =>
      this.computeNutrition(tx, tenantId, productId, variantId),
    );
  }

  /**
   * Writes the computed values to the product label (per serving). Allergens found in the
   * recipe are added; allergens declared by hand stay (a recipe cannot prove their absence).
   */
  async applyRecipeNutrition(
    auth: AuthContext,
    productId: string,
    variantId: string | null,
    meta: RequestMeta,
  ): Promise<RecipeNutritionView> {
    assertCan(auth, 'product.edit', null);
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const view = await this.computeNutrition(tx, tenantId, productId, variantId);
      if (!view.recipeFound) throw new ConflictException('Bu ürünün reçetesi yok.');
      if (NUTRIENT_KEYS.every((k) => view.nutrition[k] === null)) {
        throw new ConflictException(
          'Reçetedeki stok kartlarında besin değeri eksik; önce stok kartlarına besin değerlerini girin.',
        );
      }
      const before = await tx.nutritionFact.findUnique({ where: { productId } });
      await tx.nutritionFact.upsert({
        where: { productId },
        create: { productId, basis: 'per_serving', ...view.nutrition },
        update: { basis: 'per_serving', ...view.nutrition },
      });
      const current = await tx.productAllergen.findMany({
        where: { productId },
        select: { allergenId: true, presence: true, allergen: { select: { code: true } } },
      });
      const ids = await tx.allergen.findMany({
        where: { code: { in: view.allergens.map((a) => a.code) } },
        select: { id: true, code: true },
      });
      for (const a of view.allergens) {
        const allergenId = ids.find((x) => x.code === a.code)!.id;
        const have = current.find((c) => c.allergenId === allergenId);
        if (!have) {
          await tx.productAllergen.create({
            data: { productId, allergenId, presence: a.presence },
          });
        } else if (have.presence === 'may_contain' && a.presence === 'contains') {
          await tx.productAllergen.update({
            where: { productId_allergenId: { productId, allergenId } },
            data: { presence: 'contains' },
          });
        }
      }
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'product.nutrition_from_recipe',
        entityType: 'product',
        entityId: productId,
        before: before
          ? { energyKcal: before.energyKcal === null ? null : toNumber(before.energyKcal) }
          : undefined,
        after: {
          energyKcal: view.nutrition.energyKcal,
          allergens: view.allergens.map((a) => a.code),
          missing: view.missing,
        },
        meta,
      });
      return view;
    });
  }

  async recipe(auth: AuthContext, productId: string): Promise<RecipeDetail> {
    assertCan(auth, 'stock.view');
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, (tx) => this.loadRecipe(tx, tenantId, productId));
  }

  async saveRecipe(
    auth: AuthContext,
    productId: string,
    body: RecipeBody,
    meta: RequestMeta,
  ): Promise<RecipeDetail> {
    assertCan(auth, 'recipe.manage', null);
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: productId, tenantId, deletedAt: null },
        select: {
          id: true,
          variants: { select: { id: true } },
          modifierGroups: {
            select: { modifierGroup: { select: { modifiers: { select: { id: true } } } } },
          },
        },
      });
      if (!product) throw new NotFoundException('Ürün bulunamadı.');
      if (body.variantId && !product.variants.some((v) => v.id === body.variantId)) {
        throw new BadRequestException('Varyant bu ürüne ait değil.');
      }
      const ids = [
        ...body.items.map((i) => i.inventoryItemId),
        ...body.modifiers.map((m) => m.inventoryItemId).filter((x): x is string => !!x),
      ];
      const found = await tx.inventoryItem.count({
        where: { tenantId, id: { in: [...new Set(ids)] } },
      });
      if (found !== new Set(ids).size) throw new BadRequestException('Stok kalemi bulunamadı.');
      const ownModifiers = new Set(
        product.modifierGroups.flatMap((g) => g.modifierGroup.modifiers.map((m) => m.id)),
      );
      for (const m of body.modifiers) {
        if (!ownModifiers.has(m.modifierId))
          throw new BadRequestException('Ekstra bu ürüne ait değil.');
        if ((m.inventoryItemId === null) !== (m.inventoryQuantity === null)) {
          throw new BadRequestException('Ekstra için stok kalemi ve miktar birlikte girilmeli.');
        }
      }

      const before = await this.loadRecipe(tx, tenantId, productId);
      const existing = await tx.recipe.findFirst({
        where: { productId, variantId: body.variantId },
        select: { id: true },
      });
      if (body.items.length === 0) {
        if (existing) await tx.recipe.delete({ where: { id: existing.id } });
      } else {
        const recipeId = existing
          ? (await tx.recipe.update({ where: { id: existing.id }, data: { note: body.note } })).id
          : (
              await tx.recipe.create({
                data: { tenantId, productId, variantId: body.variantId, note: body.note },
              })
            ).id;
        await tx.recipeItem.deleteMany({ where: { recipeId } });
        await tx.recipeItem.createMany({
          data: body.items.map((i) => ({
            recipeId,
            inventoryItemId: i.inventoryItemId,
            quantity: new Prisma.Decimal(q3(i.quantity)),
          })),
        });
      }
      for (const m of body.modifiers) {
        await tx.productModifier.update({
          where: { id: m.modifierId },
          data: {
            inventoryItemId: m.inventoryItemId,
            inventoryQuantity:
              m.inventoryQuantity === null ? null : new Prisma.Decimal(q3(m.inventoryQuantity)),
          },
        });
      }
      const after = await this.loadRecipe(tx, tenantId, productId);
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'recipe.saved',
        entityType: 'product',
        entityId: productId,
        before: {
          recipes: before.recipes.map((r) => ({ variantId: r.variantId, items: r.items.length })),
        },
        after: {
          variantId: body.variantId,
          items: body.items.length,
          modifiers: body.modifiers.length,
        },
        meta,
      });
      return after;
    });
  }

  // --- helpers -----------------------------------------------------------------------------

  private async branch(tx: Tx, tenantId: string, branchId: string) {
    const b = await tx.branch.findFirst({
      where: { id: branchId, tenantId, deletedAt: null },
      select: { id: true, name: true, stockDeduction: true },
    });
    if (!b) throw new NotFoundException('Şube bulunamadı.');
    return b;
  }

  private async item(tx: Tx, tenantId: string, id: string) {
    const i = await tx.inventoryItem.findFirst({
      where: { id, tenantId },
      select: { id: true, name: true, unit: true, unitCostMinor: true, isActive: true },
    });
    if (!i) throw new NotFoundException('Stok kartı bulunamadı.');
    return i;
  }

  private async rows(
    tx: Tx,
    tenantId: string,
    branchId: string,
    onlyItemId: string | null,
    search?: string,
  ): Promise<BranchStockRow[]> {
    const items = await tx.inventoryItem.findMany({
      where: {
        tenantId,
        ...(onlyItemId ? { id: onlyItemId } : { isActive: true }),
        ...(search ? { name: { contains: search, mode: 'insensitive' } } : {}),
      },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        sku: true,
        unit: true,
        unitCostMinor: true,
        supplier: { select: { name: true } },
        stocks: { where: { branchId }, select: { quantity: true, minimumQuantity: true } },
      },
    });
    const last = await tx.stockMovement.groupBy({
      by: ['inventoryItemId'],
      where: { branchId, inventoryItemId: { in: items.map((i) => i.id) } },
      _max: { createdAt: true },
    });
    return items.map((i) => {
      const quantity = toNumber(i.stocks[0]?.quantity);
      const minimumQuantity = toNumber(i.stocks[0]?.minimumQuantity);
      return {
        inventoryItemId: i.id,
        name: i.name,
        sku: i.sku,
        unit: i.unit,
        unitCostMinor: i.unitCostMinor,
        supplier: i.supplier?.name ?? null,
        quantity,
        minimumQuantity,
        level: stockLevel(quantity, minimumQuantity),
        valueMinor: Math.max(0, Math.round(quantity * i.unitCostMinor)),
        lastMovementAt:
          last.find((l) => l.inventoryItemId === i.id)?._max.createdAt?.toISOString() ?? null,
      };
    });
  }

  private async loadRecipe(tx: Tx, tenantId: string, productId: string): Promise<RecipeDetail> {
    const p = await tx.product.findFirst({
      where: { id: productId, tenantId, deletedAt: null },
      select: {
        id: true,
        name: true,
        basePriceMinor: true,
        variants: {
          where: { isActive: true },
          orderBy: { sortOrder: 'asc' },
          select: { id: true, name: true, priceMinor: true },
        },
        recipes: {
          select: {
            variantId: true,
            note: true,
            items: {
              select: {
                inventoryItemId: true,
                quantity: true,
                inventoryItem: { select: { name: true, unit: true, unitCostMinor: true } },
              },
            },
          },
        },
        modifierGroups: {
          orderBy: { sortOrder: 'asc' },
          select: {
            modifierGroup: {
              select: {
                name: true,
                modifiers: {
                  orderBy: { sortOrder: 'asc' },
                  select: { id: true, name: true, inventoryItemId: true, inventoryQuantity: true },
                },
              },
            },
          },
        },
      },
    });
    if (!p) throw new NotFoundException('Ürün bulunamadı.');
    return {
      product: { id: p.id, name: p.name, priceMinor: p.basePriceMinor },
      variants: p.variants,
      recipes: p.recipes.map((r) => {
        const items = r.items
          .map((i) => {
            const quantity = toNumber(i.quantity);
            return {
              inventoryItemId: i.inventoryItemId,
              name: i.inventoryItem.name,
              unit: i.inventoryItem.unit,
              quantity,
              costMinor: Math.round(quantity * i.inventoryItem.unitCostMinor),
            };
          })
          .sort((a, b) => a.name.localeCompare(b.name, 'tr'));
        return {
          variantId: r.variantId,
          note: r.note,
          items,
          costMinor: items.reduce((s, i) => s + i.costMinor, 0),
        };
      }),
      modifiers: p.modifierGroups.flatMap((g) =>
        g.modifierGroup.modifiers.map((m) => ({
          id: m.id,
          group: g.modifierGroup.name,
          name: m.name,
          inventoryItemId: m.inventoryItemId,
          inventoryQuantity: m.inventoryQuantity === null ? null : toNumber(m.inventoryQuantity),
        })),
      ),
    };
  }
}
