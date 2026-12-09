import { campaignPrice, runningCampaigns } from '../campaigns/campaign-pricing.js';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { PublicMenu, PublicProduct, StockStatus } from '@cosmospos/types';
import { MEDIA_SELECT, mediaRef } from '../files/files.service.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import { isOpenNow } from './opening-hours.js';

const STOCK_RANK: Record<StockStatus, number> = { in_stock: 0, low: 1, out_of_stock: 2 };
const worst = (a: StockStatus, b: StockStatus) => (STOCK_RANK[a] >= STOCK_RANK[b] ? a : b);
const num = (d: { toNumber(): number } | null) => (d === null ? null : d.toNumber());

export type StaffMenu = Omit<PublicMenu, 'table'>;

export interface ResolvedQr {
  tenantId: string;
  branchId: string;
  tableId: string;
  qrId: string;
}

/**
 * Guest-facing menu behind a table QR code (no login). The token is the only
 * credential: it resolves to exactly one tenant, branch and table; everything
 * else is read inside that tenant's RLS scope.
 */
@Injectable()
export class PublicMenuService {
  constructor(private readonly prisma: PrismaService) {}

  /** Same 404 for unknown, revoked and inactive codes: no oracle for valid tokens. */
  async resolve(token: string): Promise<ResolvedQr> {
    const qr = await this.prisma.withSystem((tx) =>
      tx.qrCode.findFirst({
        where: {
          token,
          status: 'active',
          table: { isActive: true },
          branch: {
            isActive: true,
            deletedAt: null,
            tenant: { status: { in: ['active', 'trial'] } },
          },
        },
        select: { id: true, tenantId: true, branchId: true, tableId: true },
      }),
    );
    if (!qr)
      throw new NotFoundException('Bu QR kod geçerli değil. Lütfen personelden yardım isteyin.');
    return { tenantId: qr.tenantId, branchId: qr.branchId, tableId: qr.tableId, qrId: qr.id };
  }

  /** Like resolve(), but refuses orders while the branch is closed (unknown hours = allowed). */
  async resolveForOrdering(token: string): Promise<ResolvedQr> {
    const r = await this.resolve(token);
    const branch = await this.prisma.withTenant(r.tenantId, (tx) =>
      tx.branch.findUniqueOrThrow({
        where: { id: r.branchId },
        select: { openingHours: true, timezone: true },
      }),
    );
    if (isOpenNow(branch.openingHours, branch.timezone) === false) {
      throw new ConflictException('Şube şu an kapalı; sipariş alınamıyor.');
    }
    return r;
  }

  async menu(token: string): Promise<PublicMenu> {
    const r = await this.resolve(token);
    return this.prisma.withTenant(r.tenantId, (tx) => this.load(tx, r));
  }

  /** Same catalogue for staff taking orders (waiter / POS): branch prices, no table. */
  async staffMenu(tenantId: string, branchId: string): Promise<StaffMenu> {
    return this.prisma.withTenant(tenantId, async (tx) => {
      const { table: _table, ...menu } = await this.load(tx, {
        tenantId,
        branchId,
        tableId: null,
        qrId: '',
      });
      return menu;
    });
  }

  private async load(
    tx: Tx,
    r: Omit<ResolvedQr, 'tableId'> & { tableId: string | null },
  ): Promise<PublicMenu> {
    const [tenant, branch, table, categories, products] = await Promise.all([
      tx.tenant.findUniqueOrThrow({ where: { id: r.tenantId }, select: { name: true } }),
      tx.branch.findUniqueOrThrow({
        where: { id: r.branchId },
        select: { id: true, name: true, currency: true, openingHours: true, timezone: true },
      }),
      r.tableId
        ? tx.diningTable.findUniqueOrThrow({
            where: { id: r.tableId },
            select: { id: true, number: true, name: true },
          })
        : Promise.resolve({ id: '', number: 0, name: null }),
      tx.category.findMany({
        where: {
          tenantId: r.tenantId,
          deletedAt: null,
          isActive: true,
          OR: [{ parentId: null }, { parent: { isActive: true, deletedAt: null } }],
        },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        select: {
          id: true,
          parentId: true,
          name: true,
          description: true,
          image: { select: MEDIA_SELECT },
        },
      }),
      tx.product.findMany({
        where: {
          tenantId: r.tenantId,
          deletedAt: null,
          isActive: true,
          NOT: { branchProducts: { some: { branchId: r.branchId, isAvailable: false } } },
        },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        select: {
          id: true,
          categoryId: true,
          name: true,
          description: true,
          basePriceMinor: true,
          weightGrams: true,
          portionLabel: true,
          servingSize: true,
          ingredientsText: true,
          prepTimeMinutes: true,
          stockStatus: true,
          image: { select: MEDIA_SELECT },
          branchProducts: {
            where: { branchId: r.branchId },
            select: { priceOverrideMinor: true, stockStatus: true },
          },
          variants: {
            where: { isActive: true },
            orderBy: { sortOrder: 'asc' },
            select: { id: true, name: true, priceMinor: true, weightGrams: true, isDefault: true },
          },
          modifierGroups: {
            where: { modifierGroup: { isActive: true } },
            orderBy: { sortOrder: 'asc' },
            select: {
              modifierGroup: {
                select: {
                  id: true,
                  name: true,
                  kind: true,
                  minSelect: true,
                  maxSelect: true,
                  modifiers: {
                    where: { isActive: true },
                    orderBy: { sortOrder: 'asc' },
                    select: { id: true, name: true, priceDeltaMinor: true },
                  },
                },
              },
            },
          },
          allergens: {
            select: { presence: true, allergen: { select: { code: true, nameTr: true } } },
          },
          ingredients: {
            orderBy: { sortOrder: 'asc' },
            select: { isRemovable: true, ingredient: { select: { id: true, name: true } } },
          },
          nutrition: true,
        },
      }),
    ]);

    const visibleCategories = new Set(categories.map((c) => c.id));
    const parentOf = new Map(categories.map((c) => [c.id, c.parentId]));
    const running = await runningCampaigns(tx, r.tenantId, r.branchId, branch.timezone);
    return {
      restaurant: { name: tenant.name, logo: null },
      branch: {
        id: branch.id,
        name: branch.name,
        currency: branch.currency,
        isOpenNow: isOpenNow(branch.openingHours, branch.timezone),
      },
      table: { id: table.id, number: table.number, name: table.name },
      orderingEnabled: true,
      categories: categories.map((c) => ({
        id: c.id,
        parentId: c.parentId,
        name: c.name,
        description: c.description,
        image: mediaRef(c.image),
      })),
      products: products
        .filter((p) => visibleCategories.has(p.categoryId))
        .map((p): PublicProduct => {
          const bp = p.branchProducts[0];
          const n = p.nutrition;
          const target = {
            id: p.id,
            categoryIds: [p.categoryId, parentOf.get(p.categoryId)].filter((x): x is string => !!x),
            hasVariants: p.variants.length > 0,
          };
          const listPrice = bp?.priceOverrideMinor ?? p.basePriceMinor;
          const promo = campaignPrice(listPrice, target, running);
          return {
            id: p.id,
            categoryId: p.categoryId,
            name: p.name,
            description: p.description,
            priceMinor: promo.priceMinor,
            campaign: promo.campaign
              ? { name: promo.campaign.name, listPriceMinor: listPrice }
              : null,
            image: mediaRef(p.image),
            weightGrams: p.weightGrams,
            portionLabel: p.portionLabel,
            servingSize: p.servingSize,
            ingredientsText: p.ingredientsText,
            prepTimeMinutes: p.prepTimeMinutes,
            stockStatus: worst(p.stockStatus, bp?.stockStatus ?? 'in_stock'),
            variants: p.variants.map((v) => {
              const vp = campaignPrice(v.priceMinor, target, running);
              return {
                ...v,
                priceMinor: vp.priceMinor,
                listPriceMinor: vp.campaign ? v.priceMinor : null,
              };
            }),
            modifierGroups: p.modifierGroups
              .map((g) => g.modifierGroup)
              .filter((g) => g.modifiers.length > 0),
            allergens: p.allergens.map((a) => ({
              code: a.allergen.code,
              name: a.allergen.nameTr,
              presence: a.presence,
            })),
            ingredients: p.ingredients.map((i) => ({
              id: i.ingredient.id,
              name: i.ingredient.name,
              isRemovable: i.isRemovable,
            })),
            nutrition: n
              ? {
                  basis: n.basis,
                  energyKcal: num(n.energyKcal),
                  proteinG: num(n.proteinG),
                  carbohydrateG: num(n.carbohydrateG),
                  sugarG: num(n.sugarG),
                  fatG: num(n.fatG),
                  saturatedFatG: num(n.saturatedFatG),
                  fiberG: num(n.fiberG),
                  saltG: num(n.saltG),
                }
              : null,
          };
        }),
    };
  }
}
