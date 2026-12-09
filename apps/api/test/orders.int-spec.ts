import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API, bearer, createTenant, freshIp, login, type TenantFixture } from './fixtures.js';
import { createTestApp, createTestPrisma } from './helpers.js';

describe('Phase 6 orders: QR and staff ordering (integration)', () => {
  let app: INestApplication;
  let server: ReturnType<INestApplication['getHttpServer']>;
  const db = createTestPrisma();
  let a: TenantFixture;
  let b: TenantFixture;
  const t: Record<string, string> = {};
  const as = (key: string) => bearer(t[key]!);
  const ids: Record<string, string> = {};
  let token = '';
  let closedToken = '';
  const guest = 'guest-device-aaaaaaaa';
  const otherGuest = 'guest-device-bbbbbbbb';

  const qrOrder = (items: unknown[], key = randomUUID(), guestKey = guest, tok = token) =>
    request(server)
      .post(`${API}/public/qr/${tok}/orders`)
      .set('X-Forwarded-For', freshIp())
      .send({ idempotencyKey: key, guestKey, items });

  beforeAll(async () => {
    app = await createTestApp();
    server = app.getHttpServer();
    a = await createTenant(db, {
      plan: 'pro',
      branches: 2,
      users: {
        owner: { role: 'owner' },
        bm2: { role: 'branch_manager', branch: 1 },
        waiter: { role: 'waiter', branch: 0 },
        kitchen: { role: 'kitchen_staff', branch: 0 },
      },
    });
    b = await createTenant(db, { plan: 'pro', branches: 1, users: { owner: { role: 'owner' } } });
    for (const [key, user] of Object.entries(a.users))
      t[`a.${key}`] = (await login(app, user.email)).accessToken;
    t['b.owner'] = (await login(app, b.users.owner!.email)).accessToken;

    const branch = a.branches[0]!.id;
    const tenantId = a.tenantId;
    const cat = await db.category.create({ data: { tenantId, name: 'Ana' } });
    const product = (
      name: string,
      slug: string,
      price: number,
      extra: Record<string, unknown> = {},
    ) =>
      db.product.create({
        data: {
          tenantId,
          categoryId: cat.id,
          name,
          slug,
          basePriceMinor: price,
          taxRateBps: 1000,
          stationType: 'hot',
          ...extra,
        },
      });
    const burger = await product('Burger', 'burger', 30000);
    ids.burger = burger.id;
    await db.branchProduct.create({
      data: { tenantId, branchId: branch, productId: burger.id, priceOverrideMinor: 32000 },
    });
    // Modifier groups: one required choice, one optional add-on (max 2).
    const sauce = await db.modifierGroup.create({
      data: {
        tenantId,
        name: 'Sos',
        kind: 'choice',
        minSelect: 1,
        maxSelect: 1,
        modifiers: {
          create: [
            { tenantId, name: 'Barbekü' },
            { tenantId, name: 'Acı', priceDeltaMinor: 500 },
          ],
        },
      },
      include: { modifiers: true },
    });
    const extras = await db.modifierGroup.create({
      data: {
        tenantId,
        name: 'Ekstralar',
        kind: 'add_on',
        minSelect: 0,
        maxSelect: 2,
        modifiers: {
          create: [
            { tenantId, name: 'Cheddar', priceDeltaMinor: 2500 },
            { tenantId, name: 'Bacon', priceDeltaMinor: 4000 },
            { tenantId, name: 'Jalapeño', priceDeltaMinor: 1500 },
          ],
        },
      },
      include: { modifiers: true },
    });
    ids.bbq = sauce.modifiers.find((m) => m.name === 'Barbekü')!.id;
    ids.hot = sauce.modifiers.find((m) => m.name === 'Acı')!.id;
    ids.cheddar = extras.modifiers.find((m) => m.name === 'Cheddar')!.id;
    ids.bacon = extras.modifiers.find((m) => m.name === 'Bacon')!.id;
    ids.jalapeno = extras.modifiers.find((m) => m.name === 'Jalapeño')!.id;
    await db.productModifierGroup.createMany({
      data: [
        { productId: burger.id, modifierGroupId: sauce.id, sortOrder: 0 },
        { productId: burger.id, modifierGroupId: extras.id, sortOrder: 1 },
      ],
    });
    const onion = await db.ingredient.create({ data: { tenantId, name: 'Soğan' } });
    const bun = await db.ingredient.create({ data: { tenantId, name: 'Ekmek' } });
    ids.onion = onion.id;
    ids.bun = bun.id;
    await db.productIngredient.createMany({
      data: [
        { productId: burger.id, ingredientId: onion.id, isRemovable: true },
        { productId: burger.id, ingredientId: bun.id, isRemovable: false },
      ],
    });

    const cola = await product('Kola', 'kola', 0, {
      stationType: 'beverage',
      variants: {
        create: [
          { tenantId, name: '33 cl', priceMinor: 6000, isDefault: true },
          { tenantId, name: '1 L', priceMinor: 11000 },
        ],
      },
    });
    ids.cola = cola.id;
    const variants = await db.productVariant.findMany({ where: { productId: cola.id } });
    ids.colaSmall = variants.find((v) => v.name === '33 cl')!.id;
    ids.colaLarge = variants.find((v) => v.name === '1 L')!.id;
    ids.soldOut = (await product('Tükenen', 'tukenen', 1000, { stockStatus: 'out_of_stock' })).id;
    const hidden = await product('Şubede kapalı', 'kapali', 1000);
    await db.branchProduct.create({
      data: { tenantId, branchId: branch, productId: hidden.id, isAvailable: false },
    });
    ids.hidden = hidden.id;

    // Tables with QR codes (API creates the QR code).
    const make = async (branchId: string, number: number) => {
      const res = await request(server)
        .post(`${API}/branches/${branchId}/tables`)
        .set(as('a.owner'))
        .send({
          number,
          capacity: 4,
          areaId: null,
          posX: (number - 1) * 2,
          posY: 0,
          width: 2,
          height: 2,
        })
        .expect(201);
      return res.body as { id: string; qr: { token: string } };
    };
    const t1 = await make(branch, 1);
    ids.table1 = t1.id;
    token = t1.qr.token;
    ids.table2 = (await make(branch, 2)).id;
    const closed = await make(a.branches[1]!.id, 1);
    closedToken = closed.qr.token;
    await db.branch.update({
      where: { id: a.branches[1]!.id },
      // Open for one minute in the middle of the night, every day → closed now (practically).
      data: {
        openingHours: Object.fromEntries(
          ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [
            d,
            [{ open: '03:00', close: '03:01' }],
          ]),
        ),
      },
    });
  });

  afterAll(async () => {
    await app?.close();
    await db.$disconnect();
  });

  it('prices a QR order on the server and opens session, check and history', async () => {
    const key = randomUUID();
    const res = await qrOrder(
      [
        {
          productId: ids.burger,
          modifierIds: [ids.hot, ids.cheddar],
          removedIngredientIds: [ids.onion],
          quantity: 2,
          note: 'İyi pişmiş',
          // A client-sent price must be ignored.
          unitPriceMinor: 1,
        },
        { productId: ids.cola, variantId: ids.colaLarge, quantity: 1 },
      ],
      key,
    ).expect(201);
    // (32000 + 500 + 2500) × 2 + 11000 = 81000
    expect(res.body).toMatchObject({ status: 'pending_acceptance', totalMinor: 81000 });
    ids.order1 = res.body.id;

    const order = await db.order.findUniqueOrThrow({
      where: { id: ids.order1 },
      include: {
        items: { include: { modifiers: true } },
        statusHistory: true,
        check: true,
        tableSession: true,
      },
    });
    expect(order.tableId).toBe(ids.table1);
    expect(order.source).toBe('qr');
    expect(order.tableSession?.status).toBe('open');
    const burger = order.items.find((i) => i.productName === 'Burger')!;
    expect(burger).toMatchObject({
      unitPriceMinor: 32000,
      modifiersTotalMinor: 3000,
      lineTotalMinor: 70000,
      quantity: 2,
    });
    // KDV 10 % contained in 70000 → 6364
    expect(burger.lineTaxMinor).toBe(6364);
    expect(burger.modifiers.map((m) => `${m.action}:${m.name}`).sort()).toEqual([
      'add:Acı',
      'add:Cheddar',
      'remove:Soğan',
    ]);
    expect(order.items.find((i) => i.productName === 'Kola')?.variantName).toBe('1 L');
    expect(order.statusHistory.map((h) => h.toStatus)).toEqual(['placed', 'pending_acceptance']);
    expect(order.check).toMatchObject({ totalMinor: 81000, status: 'open' });
    expect((await db.diningTable.findUniqueOrThrow({ where: { id: ids.table1 } })).status).toBe(
      'preparing',
    );

    // Same idempotency key → same order, nothing duplicated.
    const again = await qrOrder(
      [{ productId: ids.burger, modifierIds: [ids.bbq], quantity: 1 }],
      key,
    ).expect(201);
    expect(again.body.id).toBe(ids.order1);
    expect(await db.order.count({ where: { tableId: ids.table1 } })).toBe(1);
  });

  it('enforces modifier, variant, ingredient and availability rules', async () => {
    const bad = async (items: unknown[], status = 400) =>
      (await qrOrder(items).expect(status)).body;
    expect((await bad([{ productId: ids.burger, quantity: 1 }])).details[0].path).toBe(
      'items.0.modifierIds',
    );
    await bad([{ productId: ids.burger, modifierIds: [ids.bbq, ids.hot], quantity: 1 }]);
    await bad([
      {
        productId: ids.burger,
        modifierIds: [ids.bbq, ids.cheddar, ids.bacon, ids.jalapeno],
        quantity: 1,
      },
    ]);
    await bad([
      {
        productId: ids.burger,
        modifierIds: [ids.bbq],
        removedIngredientIds: [ids.bun],
        quantity: 1,
      },
    ]);
    expect((await bad([{ productId: ids.cola, quantity: 1 }])).details[0].path).toBe(
      'items.0.variantId',
    );
    await bad([{ productId: ids.hidden, quantity: 1 }]);
    await bad([{ productId: ids.soldOut, quantity: 1 }], 409);
    await bad([{ productId: ids.burger, modifierIds: [ids.bbq], quantity: 0 }]);
    // Product of another tenant is unknown here.
    const foreign = await db.category.create({ data: { tenantId: b.tenantId, name: 'X' } });
    const fp = await db.product.create({
      data: {
        tenantId: b.tenantId,
        categoryId: foreign.id,
        name: 'Y',
        slug: 'y',
        basePriceMinor: 1,
        taxRateBps: 0,
        stationType: 'hot',
      },
    });
    await bad([{ productId: fp.id, quantity: 1 }]);
  });

  it('shows guests only their own orders and refuses orders while closed', async () => {
    await qrOrder(
      [{ productId: ids.cola, variantId: ids.colaSmall, quantity: 3 }],
      randomUUID(),
      otherGuest,
    ).expect(201);
    const mine = await request(server)
      .get(`${API}/public/qr/${token}/orders?guestKey=${guest}`)
      .expect(200);
    expect(mine.body.map((o: { id: string }) => o.id)).toEqual([ids.order1]);
    expect(mine.body[0].items[0]).toMatchObject({ name: 'Burger', quantity: 2 });
    await request(server).get(`${API}/public/qr/${token}/orders?guestKey=x`).expect(400);

    const closed = await qrOrder(
      [{ productId: ids.cola, variantId: ids.colaSmall, quantity: 1 }],
      randomUUID(),
      guest,
      closedToken,
    );
    expect(closed.status).toBe(409);
  });

  it('runs accept / reject / cancel through the state machine', async () => {
    const order = `${API}/orders/${ids.order1}/actions`;
    // Kitchen staff accept (no order.view needed for the action itself).
    const ok = await request(server)
      .post(order)
      .set(as('a.kitchen'))
      .send({ action: 'accept' })
      .expect(200);
    expect(ok.body.status).toBe('accepted');
    await request(server).post(order).set(as('a.kitchen')).send({ action: 'accept' }).expect(409);
    // Waiters may not cancel; the owner may, with a reason.
    await request(server)
      .post(order)
      .set(as('a.waiter'))
      .send({ action: 'cancel', reason: 'Müşteri vazgeçti' })
      .expect(403);
    await request(server)
      .post(order)
      .set(as('a.owner'))
      .send({ action: 'cancel', reason: 'x' })
      .expect(400);
    await request(server)
      .post(order)
      .set(as('a.owner'))
      .send({ action: 'cancel', reason: 'Müşteri vazgeçti' })
      .expect(200);

    const detail = await request(server)
      .get(`${API}/orders/${ids.order1}`)
      .set(as('a.waiter'))
      .expect(200);
    expect(detail.body.status).toBe('cancelled');
    expect(detail.body.items.every((i: { status: string }) => i.status === 'cancelled')).toBe(true);
    expect(detail.body.history.map((h: { toStatus: string }) => h.toStatus)).toEqual([
      'placed',
      'pending_acceptance',
      'accepted',
      'cancelled',
    ]);
    expect(detail.body.history[3]).toMatchObject({ reason: 'Müşteri vazgeçti', actorType: 'user' });
    // Check keeps the other guest's order only.
    const check = await db.check.findUniqueOrThrow({ where: { id: detail.body.checkId } });
    expect(check.totalMinor).toBe(18000);
    await request(server).post(order).set(as('a.owner')).send({ action: 'accept' }).expect(409);
    // History is append-only at the database level.
    await expect(
      db.orderStatusHistory.deleteMany({ where: { orderId: ids.order1 } }),
    ).rejects.toThrow();
  });

  it('takes staff orders with auto-acceptance and sequential numbers', async () => {
    const branch = a.branches[0]!.id;
    const res = await request(server)
      .post(`${API}/branches/${branch}/orders`)
      .set(as('a.waiter'))
      .send({
        idempotencyKey: randomUUID(),
        tableId: ids.table2,
        source: 'waiter',
        items: [{ productId: ids.burger, modifierIds: [ids.bbq], quantity: 1 }],
      })
      .expect(201);
    expect(res.body).toMatchObject({ status: 'accepted', source: 'waiter', totalMinor: 32000 });
    expect(res.body.createdByName).toBeTruthy();
    const counter = await request(server)
      .post(`${API}/branches/${branch}/orders`)
      .set(as('a.owner'))
      .send({
        idempotencyKey: randomUUID(),
        tableId: null,
        source: 'pos',
        items: [{ productId: ids.cola, variantId: ids.colaSmall, quantity: 1 }],
      })
      .expect(201);
    expect(counter.body.table).toBeNull();
    expect(counter.body.orderNumber).toBe(res.body.orderNumber + 1);

    const list = await request(server)
      .get(`${API}/branches/${branch}/orders?status=active`)
      .set(as('a.waiter'))
      .expect(200);
    expect(list.body.items.map((o: { id: string }) => o.id)).toContain(res.body.id);
    expect(list.body.counts.active).toBeGreaterThanOrEqual(2);
    const closed = await request(server)
      .get(`${API}/branches/${branch}/orders?status=closed`)
      .set(as('a.waiter'))
      .expect(200);
    expect(closed.body.items.map((o: { id: string }) => o.id)).toContain(ids.order1);
  });

  it('puts simultaneous first orders of a table on one check', async () => {
    const table = await request(server)
      .post(`${API}/branches/${a.branches[0]!.id}/tables`)
      .set(as('a.owner'))
      .send({ number: 77, capacity: 6, areaId: null, posX: 0, posY: 0, width: 2, height: 2 })
      .expect(201);
    const item = { productId: ids.cola, variantId: ids.colaSmall, quantity: 1 };
    const same = randomUUID();
    const keys = [same, same, ...Array.from({ length: 5 }, () => randomUUID())];
    const results = await Promise.all(
      keys.map((key) => qrOrder([item], key, guest, table.body.qr.token)),
    );
    expect(results.map((r) => r.status)).toEqual(keys.map(() => 201));
    const orders = await db.order.findMany({ where: { tableId: table.body.id } });
    expect(orders).toHaveLength(6);
    expect(new Set(orders.map((x) => x.checkId)).size).toBe(1);
  });

  it('isolates orders between tenants and branches', async () => {
    await request(server).get(`${API}/orders/${ids.order1}`).set(as('b.owner')).expect(404);
    await request(server)
      .post(`${API}/orders/${ids.order1}/actions`)
      .set(as('b.owner'))
      .send({ action: 'cancel', reason: 'Saldırı denemesi' })
      .expect(404);
    await request(server).get(`${API}/orders/${ids.order1}`).set(as('a.bm2')).expect(404);
    await request(server)
      .get(`${API}/branches/${a.branches[0]!.id}/orders`)
      .set(as('a.bm2'))
      .expect(404);
    await request(server)
      .get(`${API}/branches/${a.branches[0]!.id}/orders`)
      .set(as('b.owner'))
      .expect(404);
    // A staff order cannot target another branch's table.
    await request(server)
      .post(`${API}/branches/${a.branches[1]!.id}/orders`)
      .set(as('a.owner'))
      .send({
        idempotencyKey: randomUUID(),
        tableId: ids.table1,
        source: 'waiter',
        items: [{ productId: ids.cola, variantId: ids.colaSmall, quantity: 1 }],
      })
      .expect(404);
  });
});
