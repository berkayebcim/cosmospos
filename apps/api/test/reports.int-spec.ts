import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API, bearer, createTenant, login, type TenantFixture } from './fixtures.js';
import { createTestApp, createTestPrisma } from './helpers.js';

describe('Phase 11 reports: income, expenses, profit, food cost (integration)', () => {
  let app: INestApplication;
  let server: ReturnType<INestApplication['getHttpServer']>;
  const db = createTestPrisma();
  let a: TenantFixture;
  let b: TenantFixture;
  const t: Record<string, string> = {};
  const as = (key: string) => bearer(t[key]!);
  const ids: Record<string, string> = {};
  let branch = '';
  let today = '';

  const report = (key: string, extra = '') =>
    request(server).get(`${API}/reports/financial?from=${today}&to=${today}${extra}`).set(as(key));

  beforeAll(async () => {
    app = await createTestApp();
    server = app.getHttpServer();
    a = await createTenant(db, {
      plan: 'pro',
      branches: 2,
      users: { owner: { role: 'owner' }, waiter: { role: 'waiter', branch: 0 } },
    });
    b = await createTenant(db, { plan: 'pro', branches: 1, users: { owner: { role: 'owner' } } });
    for (const [key, user] of Object.entries(a.users))
      t[`a.${key}`] = (await login(app, user.email)).accessToken;
    t['b.owner'] = (await login(app, b.users.owner!.email)).accessToken;
    branch = a.branches[0]!.id;
    const tz = (
      await db.branch.findUniqueOrThrow({ where: { id: branch }, select: { timezone: true } })
    ).timezone;
    today = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());

    const tenantId = a.tenantId;
    const cat = await db.category.create({ data: { tenantId, name: 'Ana' } });
    ids.burger = (
      await db.product.create({
        data: {
          tenantId,
          categoryId: cat.id,
          name: 'Burger',
          slug: 'burger',
          basePriceMinor: 30000,
          stationType: 'hot',
        },
      })
    ).id;
    ids.beef = (
      await request(server)
        .post(`${API}/inventory-items`)
        .set(as('a.owner'))
        .send({ name: 'Köfte', unit: 'kg', unitCostMinor: 40000 })
        .expect(201)
    ).body.id;
    await request(server)
      .put(`${API}/products/${ids.burger}/recipe`)
      .set(as('a.owner'))
      .send({ items: [{ inventoryItemId: ids.beef, quantity: 0.15 }] })
      .expect(200);
    await request(server)
      .post(`${API}/branches/${branch}/stock/movements`)
      .set(as('a.owner'))
      .send({
        idempotencyKey: randomUUID(),
        type: 'purchase_in',
        inventoryItemId: ids.beef,
        quantity: 10,
        unitCostMinor: null,
      })
      .expect(200);
    ids.table = (
      await request(server)
        .post(`${API}/branches/${branch}/tables`)
        .set(as('a.owner'))
        .send({ number: 1, capacity: 4, areaId: null, posX: 0, posY: 0, width: 2, height: 2 })
        .expect(201)
    ).body.id;

    const order = async (quantity: number, tableId: string | null, source: string) =>
      (
        await request(server)
          .post(`${API}/branches/${branch}/orders`)
          .set(as('a.owner'))
          .send({
            idempotencyKey: randomUUID(),
            tableId,
            source,
            items: [{ productId: ids.burger, quantity }],
          })
          .expect(201)
      ).body.id as string;
    const sold = await order(2, ids.table!, 'waiter');
    const checkId = (await db.order.findUniqueOrThrow({ where: { id: sold } })).checkId!;
    const paid = await request(server)
      .post(`${API}/checks/${checkId}/payments`)
      .set(as('a.owner'))
      .send({ idempotencyKey: randomUUID(), method: 'cash', amountMinor: 60000, tipMinor: 2000 })
      .expect(200);
    await request(server)
      .post(`${API}/payments/${paid.body.payments[0].id}/refunds`)
      .set(as('a.owner'))
      .send({ idempotencyKey: randomUUID(), amountMinor: 10000, reason: 'Geç geldi' })
      .expect(200);
    const cancelled = await order(1, null, 'pos');
    await request(server)
      .post(`${API}/orders/${cancelled}/actions`)
      .set(as('a.owner'))
      .send({ action: 'cancel', reason: 'Yanlış giriş' })
      .expect(200);
  });

  afterAll(async () => {
    await app?.close();
    await db.$disconnect();
  });

  it('records operating expenses and voids them instead of deleting', async () => {
    const add = (body: Record<string, unknown>, key = 'a.owner') =>
      request(server).post(`${API}/expenses`).set(as(key)).send(body);
    const rent = await add({
      branchId: branch,
      category: 'rent',
      description: 'Aralık kirası',
      amountMinor: 500000,
      incurredOn: today,
    }).expect(201);
    expect(rent.body).toMatchObject({
      category: 'rent',
      amountMinor: 500000,
      branch: { id: branch },
      voided: null,
    });
    const wrong = await add({
      category: 'utilities',
      description: 'Yanlış fatura',
      amountMinor: 1000,
      incurredOn: today,
    }).expect(201);
    await add({
      category: 'rent',
      description: 'Gelecek',
      amountMinor: 1,
      incurredOn: '2999-01-01',
    }).expect(400);
    await add({ category: 'rent', description: 'Sıfır', amountMinor: 0, incurredOn: today }).expect(
      400,
    );
    await add(
      {
        branchId: branch,
        category: 'rent',
        description: 'Garson',
        amountMinor: 1,
        incurredOn: today,
      },
      'a.waiter',
    ).expect(403);
    await add(
      {
        branchId: branch,
        category: 'rent',
        description: 'Başka',
        amountMinor: 1,
        incurredOn: today,
      },
      'b.owner',
    ).expect(404);

    await request(server)
      .post(`${API}/expenses/${wrong.body.id}/void`)
      .set(as('a.owner'))
      .send({ reason: 'x' })
      .expect(400);
    const v = await request(server)
      .post(`${API}/expenses/${wrong.body.id}/void`)
      .set(as('a.owner'))
      .send({ reason: 'Çift giriş' })
      .expect(200);
    expect(v.body.voided).toMatchObject({ reason: 'Çift giriş' });
    await request(server)
      .post(`${API}/expenses/${wrong.body.id}/void`)
      .set(as('a.owner'))
      .send({ reason: 'Tekrar' })
      .expect(409);
    await request(server)
      .post(`${API}/expenses/${wrong.body.id}/void`)
      .set(as('b.owner'))
      .send({ reason: 'Başka' })
      .expect(404);
    await expect(db.expense.delete({ where: { id: wrong.body.id } })).rejects.toThrow();

    const list = await request(server)
      .get(`${API}/expenses?from=${today}&to=${today}`)
      .set(as('a.owner'))
      .expect(200);
    expect(list.body).toMatchObject({
      totalMinor: 500000,
      byCategory: [{ category: 'rent', amountMinor: 500000 }],
    });
    expect(list.body.items).toHaveLength(1);
    const all = await request(server)
      .get(`${API}/expenses?from=${today}&to=${today}&includeVoided=true`)
      .set(as('a.owner'))
      .expect(200);
    expect(all.body.items).toHaveLength(2);
  });

  it('computes income, expenses, profit and food cost for the period', async () => {
    const r = (await report('a.owner').expect(200)).body;
    expect(r.income).toMatchObject({
      grossMinor: 60000,
      refundMinor: 10000,
      netMinor: 50000,
      tipMinor: 2000,
    });
    expect(r.expenses).toMatchObject({
      purchaseMinor: 400000,
      operatingMinor: 500000,
      byCategory: [{ category: 'rent', amountMinor: 500000 }],
    });
    expect(r.profitMinor).toBe(50000 - 400000 - 500000);
    expect(r.foodCostMinor).toBe(12000); // 2 × 0.15 kg × ₺400 (the cancelled burger was put back)
    expect(r.orders).toMatchObject({ count: 1, cancelled: 1, averageTicketMinor: 60000 });
    expect(r.series).toEqual([
      {
        start: today,
        incomeMinor: 50000,
        purchaseMinor: 400000,
        expenseMinor: 500000,
        profitMinor: -850000,
        orders: 1,
      },
    ]);
    expect(r.byMethod).toEqual([{ method: 'cash', amountMinor: 60000, count: 1 }]);
    expect(r.bySource).toEqual([{ source: 'waiter', orders: 1, amountMinor: 60000 }]);
    expect(r.topProducts).toEqual([{ name: 'Burger', quantity: 2, amountMinor: 60000 }]);
    expect(r.byHour.reduce((s: number, h: { orders: number }) => s + h.orders, 0)).toBe(1);
  });

  it('filters by branch, buckets by month and isolates tenants', async () => {
    const other = (await report('a.owner', `&branchId=${a.branches[1]!.id}`).expect(200)).body;
    expect(other.income.netMinor).toBe(0);
    expect(other.expenses.operatingMinor).toBe(0);
    const monthly = (await report('a.owner', '&granularity=month').expect(200)).body;
    expect(monthly.series).toHaveLength(1);
    expect(monthly.series[0].start).toBe(`${today.slice(0, 7)}-01`);

    await report('a.waiter').expect(403);
    await report('b.owner', `&branchId=${branch}`).expect(404);
    const mine = (await report('b.owner').expect(200)).body;
    expect(mine).toMatchObject({ profitMinor: 0, foodCostMinor: 0, orders: { count: 0 } });
    await request(server)
      .get(`${API}/reports/financial?from=2026-01-01&to=2027-06-01`)
      .set(as('a.owner'))
      .expect(400);
    await request(server)
      .get(`${API}/reports/financial?from=2026-02-01&to=2026-01-01`)
      .set(as('a.owner'))
      .expect(400);
  });
});
