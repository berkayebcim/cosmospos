import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API, bearer, createTenant, login, type TenantFixture } from './fixtures.js';
import { createTestApp, createTestPrisma } from './helpers.js';

describe('Campaigns and salon screens (integration)', () => {
  let app: INestApplication;
  let server: ReturnType<INestApplication['getHttpServer']>;
  const db = createTestPrisma();
  let a: TenantFixture;
  let b: TenantFixture;
  const t: Record<string, string> = {};
  const as = (k: string) => bearer(t[k]!);
  const ids: Record<string, string> = {};
  let branch = '';

  const sell = async (productId: string, variantId: string | null = null) =>
    (
      await request(server)
        .post(`${API}/branches/${branch}/orders`)
        .set(as('a.cashier'))
        .send({
          idempotencyKey: randomUUID(),
          tableId: null,
          source: 'pos',
          items: [{ productId, variantId, quantity: 1 }],
        })
        .expect(201)
    ).body as { id: string; orderNumber: number; items: { unitPriceMinor: number }[] };

  beforeAll(async () => {
    app = await createTestApp();
    server = app.getHttpServer();
    a = await createTenant(db, {
      plan: 'pro',
      branches: 1,
      users: {
        owner: { role: 'owner' },
        cashier: { role: 'cashier', branch: 0 },
        waiter: { role: 'waiter', branch: 0 },
      },
    });
    b = await createTenant(db, { plan: 'pro', branches: 1, users: { owner: { role: 'owner' } } });
    for (const [k, u] of Object.entries(a.users))
      t[`a.${k}`] = (await login(app, u.email)).accessToken;
    t['b.owner'] = (await login(app, b.users.owner!.email)).accessToken;
    branch = a.branches[0]!.id;
    const cat = await db.category.create({ data: { tenantId: a.tenantId, name: 'Kahve' } });
    ids.cat = cat.id;
    ids.latte = (
      await db.product.create({
        data: {
          tenantId: a.tenantId,
          categoryId: cat.id,
          name: 'Latte',
          slug: 'latte',
          basePriceMinor: 10000,
        },
      })
    ).id;
    const tea = await db.product.create({
      data: {
        tenantId: a.tenantId,
        categoryId: cat.id,
        name: 'Çay',
        slug: 'cay',
        basePriceMinor: 3000,
      },
    });
    ids.tea = tea.id;
    ids.teaBig = (
      await db.productVariant.create({
        data: {
          tenantId: a.tenantId,
          productId: tea.id,
          name: 'Büyük',
          priceMinor: 4000,
          isDefault: true,
        },
      })
    ).id;
  });

  afterAll(async () => {
    await app.close();
    await db.$disconnect();
  });

  it('validates and permits campaigns', async () => {
    const base = { name: 'Kahve saati', kind: 'percent', percent: 20, productIds: [ids.latte] };
    await request(server).post(`${API}/campaigns`).set(as('a.waiter')).send(base).expect(403);
    await request(server)
      .post(`${API}/campaigns`)
      .set(as('a.owner'))
      .send({ ...base, productIds: [] })
      .expect(400);
    await request(server)
      .post(`${API}/campaigns`)
      .set(as('a.owner'))
      .send({ name: 'Çay 20', kind: 'fixed_price', priceMinor: 2000, productIds: [ids.tea] })
      .expect(400); // product with variants
    await request(server).post(`${API}/campaigns`).set(as('b.owner')).send(base).expect(400); // other tenant's product
  });

  it('prices orders and menus with the running campaign only', async () => {
    expect((await sell(ids.latte!)).items[0]!.unitPriceMinor).toBe(10000);
    await request(server)
      .post(`${API}/campaigns`)
      .set(as('a.owner'))
      .send({
        name: 'Gelecek',
        kind: 'percent',
        percent: 50,
        productIds: [ids.latte],
        startsOn: '2099-01-01',
      })
      .expect(201);
    const c = await request(server)
      .post(`${API}/campaigns`)
      .set(as('a.owner'))
      .send({ name: 'Kahve günü', kind: 'percent', percent: 20, categoryIds: [ids.cat] })
      .expect(201);
    expect(c.body).toMatchObject({ activeNow: true, percent: 20 });
    expect((await sell(ids.latte!)).items[0]!.unitPriceMinor).toBe(8000);
    expect((await sell(ids.tea!, ids.teaBig!)).items[0]!.unitPriceMinor).toBe(3200);
    const snap = await db.orderItem.findFirst({
      where: { productId: ids.latte, unitPriceMinor: 8000 },
      select: { snapshot: true },
    });
    expect(snap!.snapshot).toMatchObject({
      campaign: { name: 'Kahve günü', listUnitPriceMinor: 10000 },
    });

    const menu = await request(server)
      .get(`${API}/branches/${branch}/order-menu`)
      .set(as('a.cashier'))
      .expect(200);
    const latte = menu.body.products.find((p: { id: string }) => p.id === ids.latte);
    expect(latte).toMatchObject({
      priceMinor: 8000,
      campaign: { name: 'Kahve günü', listPriceMinor: 10000 },
    });

    await request(server)
      .put(`${API}/campaigns/${c.body.id}`)
      .set(as('a.owner'))
      .send({
        name: 'Kahve günü',
        kind: 'percent',
        percent: 20,
        categoryIds: [ids.cat],
        isActive: false,
      })
      .expect(200);
    expect((await sell(ids.latte!)).items[0]!.unitPriceMinor).toBe(10000);
  });

  it('serves salon screens by secret link', async () => {
    await request(server)
      .post(`${API}/branches/${branch}/displays`)
      .set(as('a.cashier'))
      .send({ name: 'TV', mode: 'order_status' })
      .expect(403);
    const board = await request(server)
      .post(`${API}/branches/${branch}/displays`)
      .set(as('a.owner'))
      .send({ name: 'Tezgâh TV', mode: 'order_status' })
      .expect(201);
    const menuTv = await request(server)
      .post(`${API}/branches/${branch}/displays`)
      .set(as('a.owner'))
      .send({
        name: 'Menü TV',
        mode: 'menu_board',
        categoryIds: [ids.cat],
        message: 'Hoş geldiniz',
      })
      .expect(201);
    await request(server).get(`${API}/branches/${branch}/displays`).set(as('b.owner')).expect(404);

    const o1 = await sell(ids.latte!);
    const o2 = await sell(ids.latte!);
    await db.order.update({ where: { id: o2.id }, data: { status: 'ready', readyAt: new Date() } });
    await db.order.update({ where: { id: o1.id }, data: { status: 'preparing' } });

    const pub = await request(server).get(`${API}/public/displays/${board.body.token}`).expect(200);
    expect(pub.body.mode).toBe('order_status');
    expect(pub.body.ready.map((o: { number: number }) => o.number)).toContain(o2.orderNumber);
    expect(pub.body.preparing.map((o: { number: number }) => o.number)).toContain(o1.orderNumber);
    expect(JSON.stringify(pub.body)).not.toContain('Latte'); // numbers only

    const mtv = await request(server)
      .get(`${API}/public/displays/${menuTv.body.token}`)
      .expect(200);
    expect(mtv.body).toMatchObject({ mode: 'menu_board', message: 'Hoş geldiniz' });
    expect(mtv.body.categories[0].items.map((i: { name: string }) => i.name).sort()).toEqual([
      'Latte',
      'Çay',
    ]);

    const rotated = await request(server)
      .post(`${API}/branches/${branch}/displays/${board.body.id}/rotate`)
      .set(as('a.owner'))
      .expect(200);
    await request(server).get(`${API}/public/displays/${board.body.token}`).expect(404);
    await request(server).get(`${API}/public/displays/${rotated.body.token}`).expect(200);
    await request(server)
      .patch(`${API}/branches/${branch}/displays/${menuTv.body.id}`)
      .set(as('a.owner'))
      .send({ name: 'Menü TV', mode: 'menu_board', isActive: false })
      .expect(200);
    await request(server).get(`${API}/public/displays/${menuTv.body.token}`).expect(404);
  });
});
