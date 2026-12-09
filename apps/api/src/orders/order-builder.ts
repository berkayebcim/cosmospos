import { BadRequestException, ConflictException } from '@nestjs/common';
import type { z } from 'zod';
import { calculateLine } from '@cosmospos/shared';
import type { orderLineSchema } from '@cosmospos/validation';
import type { Prisma } from '../generated/prisma/client.js';
import {
  campaignPrice,
  runningCampaigns,
  type CampaignRule,
} from '../campaigns/campaign-pricing.js';
import type { Tx } from '../prisma/prisma.service.js';

type Line = z.infer<typeof orderLineSchema>;

export interface BuiltItem {
  data: Omit<Prisma.OrderItemUncheckedCreateInput, 'orderId' | 'tenantId'>;
  modifiers: Omit<Prisma.OrderItemModifierUncheckedCreateInput, 'orderItemId'>[];
}

export interface BuiltOrder {
  items: BuiltItem[];
  subtotalMinor: number;
  taxMinor: number;
  totalMinor: number;
}

/** 400 with a path pointing to the offending line, so the client can show it. */
function lineError(index: number, message: string, field = 'productId'): never {
  throw new BadRequestException({
    message,
    details: [{ path: `items.${index}.${field}`, message }],
  });
}

/**
 * Prices and validates order lines on the server. Prices, tax rates, names and
 * allergens come from the catalog (branch price override, variant price,
 * modifier deltas) — never from the client. The result is a snapshot: later
 * catalog edits do not change this order.
 */
export async function buildOrderItems(
  tx: Tx,
  tenantId: string,
  branchId: string,
  lines: Line[],
  opts: { campaigns?: boolean } = {},
): Promise<BuiltOrder> {
  // Online platform orders keep the platform's own pricing; campaigns are for our channels.
  let running: CampaignRule[] = [];
  if (opts.campaigns !== false) {
    const branch = await tx.branch.findUniqueOrThrow({
      where: { id: branchId },
      select: { timezone: true },
    });
    running = await runningCampaigns(tx, tenantId, branchId, branch.timezone);
  }
  const productIds = [...new Set(lines.map((l) => l.productId))];
  const products = await tx.product.findMany({
    where: { id: { in: productIds }, tenantId, deletedAt: null },
    select: {
      id: true,
      name: true,
      description: true,
      basePriceMinor: true,
      taxRateBps: true,
      stationType: true,
      stockStatus: true,
      isActive: true,
      categoryId: true,
      category: { select: { name: true, isActive: true, deletedAt: true, parentId: true } },
      branchProducts: {
        where: { branchId },
        select: { isAvailable: true, priceOverrideMinor: true, stockStatus: true },
      },
      variants: { where: { isActive: true }, select: { id: true, name: true, priceMinor: true } },
      modifierGroups: {
        where: { modifierGroup: { isActive: true } },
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
                select: { id: true, name: true, priceDeltaMinor: true },
              },
            },
          },
        },
      },
      ingredients: {
        select: { isRemovable: true, ingredient: { select: { id: true, name: true } } },
      },
      allergens: { select: { presence: true, allergen: { select: { code: true } } } },
    },
  });
  const byId = new Map(products.map((p) => [p.id, p]));

  const items: BuiltItem[] = [];
  let subtotal = 0;
  let tax = 0;

  for (const [i, line] of lines.entries()) {
    const p = byId.get(line.productId);
    const bp = p?.branchProducts[0];
    if (
      !p ||
      !p.isActive ||
      !p.category.isActive ||
      p.category.deletedAt ||
      bp?.isAvailable === false
    ) {
      lineError(i, 'Bu ürün şu an menüde değil.');
    }
    if (p.stockStatus === 'out_of_stock' || bp?.stockStatus === 'out_of_stock') {
      throw new ConflictException({
        message: `${p.name} tükendi.`,
        details: [{ path: `items.${i}.productId`, message: `${p.name} tükendi.` }],
      });
    }

    // Price: variant price, else branch override, else base price.
    let unitPrice = bp?.priceOverrideMinor ?? p.basePriceMinor;
    let variantName: string | null = null;
    if (p.variants.length > 0) {
      const v = p.variants.find((x) => x.id === line.variantId);
      if (!v) lineError(i, `${p.name} için bir seçenek seçin.`, 'variantId');
      unitPrice = v.priceMinor;
      variantName = v.name;
    } else if (line.variantId) {
      lineError(i, 'Bu ürünün seçeneği yok.', 'variantId');
    }

    // Running campaign lowers the unit price (modifiers are not discounted).
    const listUnitPrice = unitPrice;
    const promo = campaignPrice(
      unitPrice,
      {
        id: p.id,
        categoryIds: [p.categoryId, p.category.parentId].filter((x): x is string => !!x),
        hasVariants: p.variants.length > 0,
      },
      running,
    );
    unitPrice = promo.priceMinor;

    // Modifiers: each must belong to a group attached to the product; group min/max apply.
    const groups = p.modifierGroups.map((g) => g.modifierGroup);
    const chosen = new Set(line.modifierIds);
    if (chosen.size !== line.modifierIds.length)
      lineError(i, 'Aynı ekstra iki kez seçilemez.', 'modifierIds');
    const modifiers: BuiltItem['modifiers'] = [];
    let modifierDelta = 0;
    let matched = 0;
    for (const g of groups) {
      const picked = g.modifiers.filter((m) => chosen.has(m.id));
      matched += picked.length;
      const max = g.kind === 'choice' ? 1 : g.maxSelect;
      if (picked.length < g.minSelect) {
        lineError(
          i,
          `${p.name}: "${g.name}" için en az ${g.minSelect} seçim yapın.`,
          'modifierIds',
        );
      }
      if (max !== null && picked.length > max) {
        lineError(
          i,
          `${p.name}: "${g.name}" için en fazla ${max} seçim yapılabilir.`,
          'modifierIds',
        );
      }
      for (const m of picked) {
        modifierDelta += m.priceDeltaMinor;
        modifiers.push({
          modifierId: m.id,
          action: 'add',
          groupName: g.name,
          name: m.name,
          priceDeltaMinor: m.priceDeltaMinor,
          quantity: 1,
        });
      }
    }
    if (matched !== chosen.size)
      lineError(i, 'Seçilen ekstra bu ürün için geçerli değil.', 'modifierIds');

    // Removed ingredients ("soğansız"): only those marked removable.
    const removable = new Map(
      p.ingredients.filter((x) => x.isRemovable).map((x) => [x.ingredient.id, x.ingredient.name]),
    );
    const removed = [...new Set(line.removedIngredientIds)];
    for (const id of removed) {
      const name = removable.get(id);
      if (!name) lineError(i, 'Bu malzeme üründen çıkarılamaz.', 'removedIngredientIds');
      modifiers.push({
        modifierId: null,
        action: 'remove',
        groupName: null,
        name,
        priceDeltaMinor: 0,
        quantity: 1,
      });
    }

    if (unitPrice + modifierDelta < 0) lineError(i, 'Geçersiz fiyat.');
    const totals = calculateLine({
      unitPriceMinor: unitPrice,
      modifiersPerUnitMinor: modifierDelta,
      quantity: line.quantity,
      taxRateBps: p.taxRateBps,
    });
    subtotal += totals.grossMinor;
    tax += totals.taxMinor;

    items.push({
      data: {
        productId: p.id,
        variantId: line.variantId,
        productName: p.name,
        variantName,
        stationType: p.stationType,
        unitPriceMinor: unitPrice,
        modifiersTotalMinor: modifierDelta,
        quantity: line.quantity,
        taxRateBps: p.taxRateBps,
        // Menu prices include KDV: subtotal and total are gross; tax is the contained part.
        lineSubtotalMinor: totals.grossMinor,
        lineTaxMinor: totals.taxMinor,
        lineTotalMinor: totals.grossMinor,
        note: line.note,
        allergenCodes: p.allergens
          .filter((a) => a.presence === 'contains')
          .map((a) => a.allergen.code),
        snapshot: {
          category: p.category.name,
          description: p.description,
          mayContain: p.allergens
            .filter((a) => a.presence === 'may_contain')
            .map((a) => a.allergen.code),
          removedIngredients: removed.map((id) => removable.get(id)!),
          campaign: promo.campaign
            ? { ...promo.campaign, listUnitPriceMinor: listUnitPrice }
            : null,
        },
      },
      modifiers,
    });
  }

  return { items, subtotalMinor: subtotal, taxMinor: tax, totalMinor: subtotal };
}

/** Gap-free per-branch counter ("order", "check"), incremented inside the caller's transaction. */
export async function nextBranchNumber(
  tx: Tx,
  branchId: string,
  key: 'order' | 'check',
): Promise<number> {
  const rows = await tx.$queryRaw<{ value: number }[]>`
    INSERT INTO branch_sequences (branch_id, key, value) VALUES (${branchId}::uuid, ${key}, 1)
    ON CONFLICT (branch_id, key) DO UPDATE SET value = branch_sequences.value + 1
    RETURNING value`;
  return rows[0]!.value;
}
