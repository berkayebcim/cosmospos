import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API, bearer, createTenant, login, type TenantFixture } from './fixtures.js';
import { createTestApp, createTestPrisma } from './helpers.js';

interface Row {
  inventoryItemId: string;
  name: string;
  quantity: number;
  minimumQuantity: number;
  level: string;
  valueMinor: number;
}

describe('Phase 10 stock: cards, supply, waste, count, transfer, recipes, deduction (integration)', () => {
  let app: INestApplication;
  let server: ReturnType<INestApplication['getHttpServer']>;
  const db = createTestPrisma();
  let a: TenantFixture;
  let b: TenantFixture;
  const t: Record<string, string> = {};
  const as = (key: string) => bearer(t[key]!);
  const ids: Record<string, string> = {};
  let branch = '';
  let branch2 = '';

  const stock = async (branchId = branch) =>
    (await request(server).get(`${API}/branches/${branchId}/stock`).set(as('a.owner')).expect(200))
      .body as { rows: Row[]; totals: Record<string, number>; deduction: string };
  const qty = async (name: string, branchId = branch) =>
    (await stock(branchId)).rows.find((r) => r.name === name)!.quantity;
  const move = (key: string, body: Record<string, unknown>, branchId = branch) =>
    request(server)
      .post(`${API}/branches/${branchId}/stock/movements`)
      .set(as(key))
      .send({ idempotencyKey: randomUUID(), ...body });
  const order = async (items: Record<string, unknown>[]) =>
    (
      await request(server)
        .post(`${API}/branches/${branch}/orders`)
        .set(as('a.owner'))
        .send({ idempotencyKey: randomUUID(), tableId: null, source: 'pos', items })
        .expect(201)
    ).body as { id: string };

  beforeAll(async () => {
    app = await createTestApp();
    server = app.getHttpServer();
    a = await createTenant(db, {
      plan: 'pro',
      branches: 2,
      users: {
        owner: { role: 'owner' },
        chef: { role: 'kitchen_staff', branch: 0 },
        stock: { role: 'stock_manager', branch: 0 },
      },
    });
    b = await createTenant(db, { plan: 'pro', branches: 1, users: { owner: { role: 'owner' } } });
    for (const [key, user] of Object.entries(a.users))
      t[`a.${key}`] = (await login(app, user.email)).accessToken;
    t['b.owner'] = (await login(app, b.users.owner!.email)).accessToken;
    branch = a.branches[0]!.id;
    branch2 = a.branches[1]!.id;

    const tenantId = a.tenantId;
    const cat = await db.category.create({ data: { tenantId, name: 'Ana' } });
    const burger = await db.product.create({
      data: {
        tenantId,
        categoryId: cat.id,
        name: 'Burger',
        slug: 'burger',
        basePriceMinor: 30000,
        stationType: 'hot',
      },
    });
    ids.burger = burger.id;
    const onion = await db.ingredient.create({ data: { tenantId, name: 'Soğan' } });
    ids.onionIngredient = onion.id;
    await db.productIngredient.create({
      data: { productId: burger.id, ingredientId: onion.id, isRemovable: true },
    });
    const group = await db.modifierGroup.create({ data: { tenantId, name: 'Ekstralar' } });
    ids.cheese = (
      await db.productModifier.create({
        data: { tenantId, modifierGroupId: group.id, name: 'Cheddar', priceDeltaMinor: 3000 },
      })
    ).id;
    await db.productModifierGroup.create({
      data: { productId: burger.id, modifierGroupId: group.id },
    });
  });

  afterAll(async () => {
    await app?.close();
    await db.$disconnect();
  });

  it('manages suppliers and stock cards with permissions', async () => {
    const sup = await request(server)
      .post(`${API}/suppliers`)
      .set(as('a.owner'))
      .send({ name: 'Kasap Ali', phone: '+90 532 000 00 00', taxNumber: '1234567890' })
      .expect(201);
    ids.supplier = sup.body.id;
    await request(server)
      .post(`${API}/suppliers`)
      .set(as('a.owner'))
      .send({ name: 'Kasap Ali' })
      .expect(409);
    await request(server)
      .post(`${API}/suppliers`)
      .set(as('a.chef'))
      .send({ name: 'X Gıda' })
      .expect(403);

    const card = (name: string, unit: string, unitCostMinor: number) =>
      request(server)
        .post(`${API}/inventory-items`)
        .set(as('a.owner'))
        .send({ name, unit, unitCostMinor, supplierId: ids.supplier });
    ids.beef = (await card('Köfte', 'kg', 40000).expect(201)).body.id;
    ids.bun = (await card('Ekmek', 'piece', 500).expect(201)).body.id;
    ids.onion = (await card('soğan', 'kg', 2000).expect(201)).body.id;
    ids.cheddar = (await card('Cheddar', 'kg', 60000).expect(201)).body.id;
    await card('Köfte', 'kg', 1).expect(409);
    await request(server)
      .post(`${API}/inventory-items`)
      .set(as('a.stock'))
      .send({ name: 'Yağ', unit: 'l' })
      .expect(403); // branch-scoped stock manager: cards are business-wide

    const list = await request(server).get(`${API}/inventory-items`).set(as('a.chef')).expect(200);
    expect(list.body.map((i: { name: string }) => i.name)).toEqual([
      'Cheddar',
      'Ekmek',
      'Köfte',
      'soğan',
    ]);
    await request(server).get(`${API}/inventory-items`).set(as('b.owner')).expect(200).expect([]);
  });

  it('records supply, waste, corrections and counts as an immutable ledger', async () => {
    const key = randomUUID();
    const supply = {
      type: 'purchase_in',
      inventoryItemId: ids.beef,
      quantity: 10,
      unitCostMinor: 42000,
    };
    const r1 = await request(server)
      .post(`${API}/branches/${branch}/stock/movements`)
      .set(as('a.stock'))
      .send({ idempotencyKey: key, ...supply })
      .expect(200);
    expect(r1.body).toMatchObject({
      quantity: 10,
      unitCostMinor: 42000,
      valueMinor: 420000,
      level: 'ok',
    });
    // Retried request: no second delivery.
    await request(server)
      .post(`${API}/branches/${branch}/stock/movements`)
      .set(as('a.stock'))
      .send({ idempotencyKey: key, ...supply })
      .expect(200);
    expect(await qty('Köfte')).toBe(10);

    await move('a.stock', { type: 'waste', inventoryItemId: ids.beef, quantity: 0.5 }).expect(400); // note required
    await move('a.stock', {
      type: 'waste',
      inventoryItemId: ids.beef,
      quantity: 0.5,
      note: 'Bozuldu',
    }).expect(200);
    await move('a.stock', {
      type: 'manual_adjustment',
      inventoryItemId: ids.beef,
      quantity: 0.25,
      note: 'Tartı',
    }).expect(200);
    const counted = await move('a.stock', {
      type: 'count',
      inventoryItemId: ids.beef,
      countedQuantity: 9,
    }).expect(200);
    expect(counted.body.quantity).toBe(9);
    await move('a.stock', { type: 'purchase_in', inventoryItemId: ids.bun, quantity: 1 }).expect(
      200,
    );
    await move('a.stock', {
      type: 'purchase_in',
      inventoryItemId: ids.onion,
      quantity: 1.0005,
    }).expect(400);
    await move('a.stock', { type: 'purchase_in', inventoryItemId: ids.onion, quantity: 1 }).expect(
      200,
    );
    await move('a.stock', {
      type: 'purchase_in',
      inventoryItemId: ids.cheddar,
      quantity: 2,
    }).expect(200);
    await move('a.chef', {
      type: 'waste',
      inventoryItemId: ids.beef,
      quantity: 1,
      note: 'deneme',
    }).expect(403);
    await move('b.owner', {
      type: 'waste',
      inventoryItemId: ids.beef,
      quantity: 1,
      note: 'deneme',
    }).expect(404);

    const m = await request(server)
      .get(`${API}/branches/${branch}/stock/movements?inventoryItemId=${ids.beef}`)
      .set(as('a.chef'))
      .expect(200);
    expect(
      m.body.items.map((x: { type: string; quantity: number }) => [x.type, x.quantity]),
    ).toEqual([
      ['count_adjustment', -0.75],
      ['manual_adjustment', 0.25],
      ['waste', -0.5],
      ['purchase_in', 10],
    ]);
    const mv = await db.stockMovement.findFirstOrThrow({ where: { inventoryItemId: ids.beef } });
    await expect(
      db.stockMovement.update({ where: { id: mv.id }, data: { note: 'x' } }),
    ).rejects.toThrow();
    await expect(db.stockMovement.delete({ where: { id: mv.id } })).rejects.toThrow();

    // Unit of a card with history cannot change.
    await request(server)
      .patch(`${API}/inventory-items/${ids.beef}`)
      .set(as('a.owner'))
      .send({ name: 'Köfte', unit: 'g', unitCostMinor: 42000, supplierId: ids.supplier })
      .expect(409);
  });

  it('flags low and out-of-stock items against branch minimums', async () => {
    await request(server)
      .patch(`${API}/branches/${branch}/stock/${ids.bun}`)
      .set(as('a.stock'))
      .send({ minimumQuantity: 5 })
      .expect(200)
      .expect((r) => expect(r.body.level).toBe('low'));
    const s = await stock();
    expect(s.deduction).toBe('on_accept');
    expect(s.totals).toMatchObject({ items: 4, low: 1, out: 0 });
    const low = await request(server)
      .get(`${API}/branches/${branch}/stock?filter=low`)
      .set(as('a.chef'))
      .expect(200);
    expect(low.body.rows.map((r: Row) => r.name)).toEqual(['Ekmek']);
  });

  it('saves recipes with extras and deducts on accept, skipping removed ingredients', async () => {
    await request(server)
      .put(`${API}/products/${ids.burger}/recipe`)
      .set(as('a.stock'))
      .send({ items: [{ inventoryItemId: ids.beef, quantity: 0.15 }] })
      .expect(403);
    await request(server)
      .put(`${API}/products/${ids.burger}/recipe`)
      .set(as('a.owner'))
      .send({
        items: [
          { inventoryItemId: ids.beef, quantity: 0.15 },
          { inventoryItemId: ids.beef, quantity: 0.1 },
        ],
      })
      .expect(400);
    const saved = await request(server)
      .put(`${API}/products/${ids.burger}/recipe`)
      .set(as('a.owner'))
      .send({
        items: [
          { inventoryItemId: ids.beef, quantity: 0.15 },
          { inventoryItemId: ids.bun, quantity: 1 },
          { inventoryItemId: ids.onion, quantity: 0.02 },
        ],
        modifiers: [
          { modifierId: ids.cheese, inventoryItemId: ids.cheddar, inventoryQuantity: 0.03 },
        ],
      })
      .expect(200);
    expect(saved.body.recipes[0].costMinor).toBe(Math.round(0.15 * 42000) + 500 + 40);
    expect(saved.body.modifiers[0]).toMatchObject({
      inventoryItemId: ids.cheddar,
      inventoryQuantity: 0.03,
    });
    const overview = await request(server).get(`${API}/recipes`).set(as('a.chef')).expect(200);
    expect(
      overview.body.find((r: { productId: string }) => r.productId === ids.burger).recipes[0]
        .itemCount,
    ).toBe(3);

    const o = await order([
      { productId: ids.burger, quantity: 2, modifierIds: [ids.cheese] },
      { productId: ids.burger, quantity: 1, removedIngredientIds: [ids.onionIngredient] },
    ]);
    ids.order = o.id;
    expect(await qty('Köfte')).toBe(9 - 0.45);
    expect(await qty('Ekmek')).toBe(-2);
    expect(await qty('soğan')).toBe(1 - 0.04);
    expect(await qty('Cheddar')).toBe(2 - 0.06);
    expect((await stock()).totals.out).toBe(1);
    const sales = await db.stockMovement.count({
      where: { orderItem: { orderId: o.id }, type: 'sale_out' },
    });
    expect(sales).toBe(6);
  });

  it('puts stock back when the order is cancelled, once', async () => {
    await request(server)
      .post(`${API}/orders/${ids.order}/actions`)
      .set(as('a.owner'))
      .send({ action: 'cancel', reason: 'Müşteri vazgeçti' })
      .expect(200);
    expect(await qty('Köfte')).toBe(9);
    expect(await qty('Ekmek')).toBe(1);
    expect(await qty('Cheddar')).toBe(2);
    const reversals = await db.stockMovement.count({
      where: { orderItem: { orderId: ids.order }, type: 'sale_reversal' },
    });
    expect(reversals).toBe(6);
  });

  it('deducts when ready if the branch is set to "on ready"', async () => {
    await db.branch.update({ where: { id: branch }, data: { stockDeduction: 'on_ready' } });
    const o = await order([{ productId: ids.burger, quantity: 1 }]);
    expect(await qty('Köfte')).toBe(9);
    for (const tk of await db.kitchenTicket.findMany({
      where: { orderId: o.id },
      select: { id: true },
    })) {
      await request(server)
        .post(`${API}/kitchen/tickets/${tk.id}/ready`)
        .set(as('a.owner'))
        .send({})
        .expect(200);
    }
    expect(await qty('Köfte')).toBe(8.85);
    await db.branch.update({ where: { id: branch }, data: { stockDeduction: 'on_accept' } });
  });

  it('transfers between branches as two linked legs', async () => {
    const send = (quantity: number, key = randomUUID()) =>
      request(server)
        .post(`${API}/branches/${branch}/stock/transfers`)
        .set(as('a.owner'))
        .send({ idempotencyKey: key, toBranchId: branch2, inventoryItemId: ids.beef, quantity });
    await send(100).expect(409);
    const key = randomUUID();
    await send(2, key).expect(200);
    await send(2, key).expect(200);
    expect(await qty('Köfte')).toBe(6.85);
    expect(await qty('Köfte', branch2)).toBe(2);
    const m = await request(server)
      .get(`${API}/branches/${branch2}/stock/movements?type=transfer_in`)
      .set(as('a.owner'))
      .expect(200);
    expect(m.body.items[0]).toMatchObject({ quantity: 2, counterpartBranch: 'Şube 1' });
    // Branch-scoped stock manager cannot reach the other branch.
    await request(server)
      .post(`${API}/branches/${branch}/stock/transfers`)
      .set(as('a.stock'))
      .send({
        idempotencyKey: randomUUID(),
        toBranchId: branch2,
        inventoryItemId: ids.beef,
        quantity: 1,
      })
      .expect(404);
    await request(server).get(`${API}/branches/${branch2}/stock`).set(as('a.stock')).expect(404);
    await request(server).get(`${API}/branches/${branch}/stock`).set(as('b.owner')).expect(404);
  });
});
