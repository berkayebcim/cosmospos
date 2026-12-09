import { Prisma } from '../generated/prisma/client.js';
import type { Tx } from '../prisma/prisma.service.js';

/**
 * Stock ledger core. `stock_movements` is append-only; `inventory_stocks.quantity`
 * is the running balance and is only ever changed together with a movement row,
 * inside the caller's transaction.
 */

type MovementType = Prisma.StockMovementCreateManyInput['type'];

export const toNumber = (d: Prisma.Decimal | number | null | undefined): number =>
  d === null || d === undefined ? 0 : typeof d === 'number' ? d : d.toNumber();

/** Rounds to the column's 3 decimals so float noise never reaches the database. */
export const q3 = (v: number) => Math.round(v * 1000) / 1000;

/** Ensures the branch balance row exists and locks it; returns the current quantity. */
export async function lockStock(
  tx: Tx,
  tenantId: string,
  branchId: string,
  inventoryItemId: string,
): Promise<number> {
  await tx.$executeRaw`
    INSERT INTO inventory_stocks (branch_id, inventory_item_id, tenant_id, quantity, minimum_quantity, updated_at)
    VALUES (${branchId}::uuid, ${inventoryItemId}::uuid, ${tenantId}::uuid, 0, 0, now())
    ON CONFLICT (branch_id, inventory_item_id) DO NOTHING`;
  const rows = await tx.$queryRaw<{ quantity: Prisma.Decimal }[]>`
    SELECT quantity FROM inventory_stocks
    WHERE branch_id = ${branchId}::uuid AND inventory_item_id = ${inventoryItemId}::uuid
    FOR UPDATE`;
  return toNumber(rows[0]?.quantity);
}

export interface MovementInput {
  inventoryItemId: string;
  type: MovementType;
  /** Signed: + in, − out. */
  quantity: number;
  unitCostMinor?: number | null;
  orderItemId?: string | null;
  correlationId?: string | null;
  note?: string | null;
}

/**
 * Writes movements and moves the balances. Rows are locked in a stable order
 * (by item id) so concurrent writers cannot deadlock.
 */
export async function applyMovements(
  tx: Tx,
  tenantId: string,
  branchId: string,
  actorUserId: string | null,
  movements: MovementInput[],
): Promise<void> {
  const list = movements
    .map((m) => ({ ...m, quantity: q3(m.quantity) }))
    .filter((m) => m.quantity !== 0);
  if (list.length === 0) return;
  const deltas = new Map<string, number>();
  for (const m of list)
    deltas.set(m.inventoryItemId, (deltas.get(m.inventoryItemId) ?? 0) + m.quantity);
  for (const id of [...deltas.keys()].sort()) await lockStock(tx, tenantId, branchId, id);
  await tx.stockMovement.createMany({
    data: list.map((m) => ({
      tenantId,
      branchId,
      inventoryItemId: m.inventoryItemId,
      type: m.type,
      quantity: new Prisma.Decimal(m.quantity),
      unitCostMinor: m.unitCostMinor ?? null,
      orderItemId: m.orderItemId ?? null,
      correlationId: m.correlationId ?? null,
      note: m.note ?? null,
      createdById: actorUserId,
    })),
  });
  for (const [id, delta] of [...deltas.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const d = q3(delta);
    if (d === 0) continue;
    await tx.$executeRaw`
      UPDATE inventory_stocks SET quantity = quantity + ${d}::numeric, updated_at = now()
      WHERE branch_id = ${branchId}::uuid AND inventory_item_id = ${id}::uuid`;
  }
}

type Trigger = 'on_accept' | 'on_ready' | 'on_payment' | 'manual';

async function triggerOf(tx: Tx, branchId: string): Promise<Trigger> {
  const b = await tx.branch.findUniqueOrThrow({
    where: { id: branchId },
    select: { stockDeduction: true },
  });
  return b.stockDeduction;
}

/**
 * Deducts recipe stock for order items (idempotent: items that already have a
 * sale movement are skipped). Removed ingredients ("soğansız") are not
 * deducted when the ingredient is linked to (or named like) a stock item;
 * selected extras deduct their own linked stock.
 */
export async function deductOrderItems(
  tx: Tx,
  tenantId: string,
  branchId: string,
  orderItemIds: string[],
  actorUserId: string | null,
): Promise<void> {
  if (orderItemIds.length === 0) return;
  const items = await tx.orderItem.findMany({
    where: {
      id: { in: orderItemIds },
      status: { notIn: ['cancelled', 'rejected'] },
      stockMovements: { none: { type: 'sale_out' } },
    },
    select: {
      id: true,
      productId: true,
      variantId: true,
      quantity: true,
      modifiers: { select: { modifierId: true, action: true, name: true, quantity: true } },
    },
  });
  if (items.length === 0) return;

  const productIds = [...new Set(items.map((i) => i.productId).filter((x): x is string => !!x))];
  const recipes = await tx.recipe.findMany({
    where: { productId: { in: productIds } },
    select: {
      productId: true,
      variantId: true,
      items: {
        select: {
          inventoryItemId: true,
          quantity: true,
          inventoryItem: { select: { unitCostMinor: true } },
        },
      },
    },
  });
  const recipeFor = (productId: string, variantId: string | null) =>
    recipes.find(
      (r) => r.productId === productId && r.variantId === variantId && variantId !== null,
    ) ?? recipes.find((r) => r.productId === productId && r.variantId === null);

  // Removed ingredient names → stock items they stand for.
  const removedNames = [
    ...new Set(
      items.flatMap((i) => i.modifiers.filter((m) => m.action === 'remove').map((m) => m.name)),
    ),
  ];
  const removedMap = new Map<string, Set<string>>(); // lower(name) → inventory item ids
  if (removedNames.length) {
    const [ingredients, named] = await Promise.all([
      tx.ingredient.findMany({
        where: { tenantId, name: { in: removedNames }, inventoryItemId: { not: null } },
        select: { name: true, inventoryItemId: true },
      }),
      tx.inventoryItem.findMany({
        where: {
          tenantId,
          OR: removedNames.map((n) => ({ name: { equals: n, mode: 'insensitive' as const } })),
        },
        select: { id: true, name: true },
      }),
    ]);
    const add = (name: string, id: string) => {
      const k = name.toLocaleLowerCase('tr-TR');
      removedMap.set(k, (removedMap.get(k) ?? new Set()).add(id));
    };
    for (const i of ingredients) add(i.name, i.inventoryItemId!);
    for (const i of named) add(i.name, i.id);
  }

  const modifierIds = [
    ...new Set(
      items.flatMap((i) =>
        i.modifiers.filter((m) => m.action === 'add' && m.modifierId).map((m) => m.modifierId!),
      ),
    ),
  ];
  const modifierStock = modifierIds.length
    ? await tx.productModifier.findMany({
        where: {
          id: { in: modifierIds },
          inventoryItemId: { not: null },
          inventoryQuantity: { not: null },
        },
        select: {
          id: true,
          inventoryItemId: true,
          inventoryQuantity: true,
          inventoryItem: { select: { unitCostMinor: true } },
        },
      })
    : [];

  const movements: MovementInput[] = [];
  for (const item of items) {
    const skip = new Set<string>();
    for (const m of item.modifiers) {
      if (m.action !== 'remove') continue;
      for (const id of removedMap.get(m.name.toLocaleLowerCase('tr-TR')) ?? []) skip.add(id);
    }
    const perItem = new Map<string, { qty: number; cost: number }>();
    const recipe = item.productId ? recipeFor(item.productId, item.variantId) : undefined;
    for (const r of recipe?.items ?? []) {
      if (skip.has(r.inventoryItemId)) continue;
      const cur = perItem.get(r.inventoryItemId);
      perItem.set(r.inventoryItemId, {
        qty: (cur?.qty ?? 0) + toNumber(r.quantity) * item.quantity,
        cost: r.inventoryItem.unitCostMinor,
      });
    }
    for (const m of item.modifiers) {
      if (m.action !== 'add' || !m.modifierId) continue;
      const ms = modifierStock.find((x) => x.id === m.modifierId);
      if (!ms) continue;
      const cur = perItem.get(ms.inventoryItemId!);
      perItem.set(ms.inventoryItemId!, {
        qty: (cur?.qty ?? 0) + toNumber(ms.inventoryQuantity) * m.quantity * item.quantity,
        cost: ms.inventoryItem!.unitCostMinor,
      });
    }
    for (const [inventoryItemId, v] of perItem) {
      movements.push({
        inventoryItemId,
        type: 'sale_out',
        quantity: -v.qty,
        unitCostMinor: v.cost,
        orderItemId: item.id,
      });
    }
  }
  await applyMovements(tx, tenantId, branchId, actorUserId, movements);
}

/** Puts back stock deducted for these order items (once per sale movement). */
export async function reverseOrderItems(
  tx: Tx,
  tenantId: string,
  branchId: string,
  orderItemIds: string[],
  actorUserId: string | null,
): Promise<void> {
  if (orderItemIds.length === 0) return;
  const sales = await tx.stockMovement.findMany({
    where: { orderItemId: { in: orderItemIds }, type: 'sale_out' },
    select: {
      id: true,
      inventoryItemId: true,
      quantity: true,
      unitCostMinor: true,
      orderItemId: true,
    },
  });
  if (sales.length === 0) return;
  const reversed = new Set(
    (
      await tx.stockMovement.findMany({
        where: { type: 'sale_reversal', correlationId: { in: sales.map((s) => s.id) } },
        select: { correlationId: true },
      })
    ).map((r) => r.correlationId),
  );
  await applyMovements(
    tx,
    tenantId,
    branchId,
    actorUserId,
    sales
      .filter((s) => !reversed.has(s.id))
      .map((s) => ({
        inventoryItemId: s.inventoryItemId,
        type: 'sale_reversal' as const,
        quantity: -toNumber(s.quantity),
        unitCostMinor: s.unitCostMinor,
        orderItemId: s.orderItemId,
        correlationId: s.id,
        note: 'Sipariş iptal edildi',
      })),
  );
}

const liveItems = async (tx: Tx, where: Prisma.OrderItemWhereInput) =>
  (
    await tx.orderItem.findMany({
      where: { ...where, status: { notIn: ['cancelled', 'rejected'] } },
      select: { id: true },
    })
  ).map((i) => i.id);

/** Hook: an order was accepted (routed to the kitchen). */
export async function onOrderAccepted(
  tx: Tx,
  tenantId: string,
  branchId: string,
  orderId: string,
  actorUserId: string | null,
) {
  if ((await triggerOf(tx, branchId)) !== 'on_accept') return;
  await deductOrderItems(tx, tenantId, branchId, await liveItems(tx, { orderId }), actorUserId);
}

/** Hook: kitchen marked these order items ready. */
export async function onItemsReady(
  tx: Tx,
  tenantId: string,
  branchId: string,
  orderItemIds: string[],
  actorUserId: string | null,
) {
  if ((await triggerOf(tx, branchId)) !== 'on_ready') return;
  await deductOrderItems(tx, tenantId, branchId, orderItemIds, actorUserId);
}

/** Hook: a check became fully paid. */
export async function onCheckPaid(
  tx: Tx,
  tenantId: string,
  branchId: string,
  checkId: string,
  actorUserId: string | null,
) {
  if ((await triggerOf(tx, branchId)) !== 'on_payment') return;
  await deductOrderItems(
    tx,
    tenantId,
    branchId,
    await liveItems(tx, { order: { checkId, status: { notIn: ['cancelled', 'rejected'] } } }),
    actorUserId,
  );
}

/** Hook: an order was cancelled or rejected — whatever was deducted goes back. */
export async function onOrderCancelled(
  tx: Tx,
  tenantId: string,
  branchId: string,
  orderId: string,
  actorUserId: string | null,
) {
  const ids = (await tx.orderItem.findMany({ where: { orderId }, select: { id: true } })).map(
    (i) => i.id,
  );
  await reverseOrderItems(tx, tenantId, branchId, ids, actorUserId);
}
