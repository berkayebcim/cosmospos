import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API, bearer, createTenant, login, type TenantFixture } from './fixtures.js';
import { createTestApp, createTestPrisma } from './helpers.js';

const N = (kcal: number, protein: number) => ({
  energyKcal: kcal,
  proteinG: protein,
  carbohydrateG: 0,
  fatG: 0,
  saturatedFatG: 0,
  sugarG: 0,
  fiberG: 0,
  saltG: 0,
});

describe('Recipe nutrition and supplier ledger (integration)', () => {
  let app: INestApplication;
  let server: ReturnType<INestApplication['getHttpServer']>;
  const db = createTestPrisma();
  let a: TenantFixture;
  let b: TenantFixture;
  const t: Record<string, string> = {};
  const as = (k: string) => bearer(t[k]!);
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    app = await createTestApp();
    server = app.getHttpServer();
    a = await createTenant(db, {
      plan: 'pro',
      branches: 1,
      users: { owner: { role: 'owner' }, chef: { role: 'kitchen_staff', branch: 0 } },
    });
    b = await createTenant(db, { plan: 'pro', branches: 1, users: { owner: { role: 'owner' } } });
    for (const [k, u] of Object.entries(a.users))
      t[`a.${k}`] = (await login(app, u.email)).accessToken;
    t['b.owner'] = (await login(app, b.users.owner!.email)).accessToken;
    const cat = await db.category.create({ data: { tenantId: a.tenantId, name: 'Ana' } });
    ids.burger = (
      await db.product.create({
        data: {
          tenantId: a.tenantId,
          categoryId: cat.id,
          name: 'Burger',
          slug: 'burger',
          basePriceMinor: 30000,
        },
      })
    ).id;
    ids.supplier = (
      await request(server)
        .post(`${API}/suppliers`)
        .set(as('a.owner'))
        .send({ name: 'Et Toptan' })
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    await app.close();
    await db.$disconnect();
  });

  it('computes and applies nutrition and allergens from the recipe', async () => {
    const item = (body: Record<string, unknown>) =>
      request(server).post(`${API}/inventory-items`).set(as('a.owner')).send(body).expect(201);
    ids.beef = (await item({ name: 'Kıyma', unit: 'kg', nutrition: N(250, 20) })).body.id;
    const bun = await item({
      name: 'Ekmek',
      unit: 'piece',
      nutrition: N(200, 7),
      allergens: [
        { code: 'gluten', presence: 'contains' },
        { code: 'sesame', presence: 'may_contain' },
      ],
    });
    expect(bun.body.allergens).toHaveLength(2);
    expect(bun.body.nutrition.energyKcal).toBe(200);
    await request(server)
      .post(`${API}/inventory-items`)
      .set(as('a.owner'))
      .send({ name: 'X', unit: 'g', allergens: [{ code: 'nope', presence: 'contains' }] })
      .expect(400);

    await request(server)
      .post(`${API}/products/${ids.burger}/recipe-nutrition/apply`)
      .set(as('a.owner'))
      .expect(409); // no recipe yet
    await request(server)
      .put(`${API}/products/${ids.burger}/recipe`)
      .set(as('a.owner'))
      .send({
        items: [
          { inventoryItemId: ids.beef, quantity: 0.15 },
          { inventoryItemId: bun.body.id, quantity: 1 },
        ],
      })
      .expect(200);
    const view = await request(server)
      .get(`${API}/products/${ids.burger}/recipe-nutrition`)
      .set(as('a.chef'))
      .expect(200);
    expect(view.body.nutrition.energyKcal).toBe(575);
    expect(view.body.nutrition.proteinG).toBe(37);
    expect(view.body.weightG).toBeNull();
    expect(view.body.allergens.map((x: { code: string }) => x.code).sort()).toEqual([
      'gluten',
      'sesame',
    ]);

    await request(server)
      .post(`${API}/products/${ids.burger}/recipe-nutrition/apply`)
      .set(as('a.chef'))
      .expect(403);
    await request(server)
      .post(`${API}/products/${ids.burger}/recipe-nutrition/apply`)
      .set(as('a.owner'))
      .expect(200);
    const fact = await db.nutritionFact.findUniqueOrThrow({ where: { productId: ids.burger } });
    expect(Number(fact.energyKcal)).toBe(575);
    expect(fact.basis).toBe('per_serving');
    expect(await db.productAllergen.count({ where: { productId: ids.burger } })).toBe(2);

    await request(server)
      .get(`${API}/products/${ids.burger}/recipe-nutrition`)
      .set(as('b.owner'))
      .expect(404);
  });

  it('keeps a supplier account: invoices, payments, void, overdue', async () => {
    const post = (body: Record<string, unknown>, key = 'a.owner') =>
      request(server).post(`${API}/suppliers/${ids.supplier}/transactions`).set(as(key)).send(body);
    await post({
      type: 'invoice',
      amountMinor: 100000,
      occurredOn: '2026-11-01',
      dueOn: '2026-11-15',
      description: 'Kasım faturası',
    }).expect(201);
    await post({
      type: 'invoice',
      amountMinor: 50000,
      occurredOn: '2026-12-01',
      dueOn: '2099-01-01',
      description: 'Aralık faturası',
    }).expect(201);
    await post({
      type: 'payment',
      amountMinor: 30000,
      occurredOn: '2026-11-20',
      method: 'cash',
      description: 'Nakit ödeme',
    }).expect(201);
    await post({
      type: 'invoice',
      amountMinor: 1000,
      occurredOn: '2026-12-01',
      method: 'cash',
      description: 'Hatalı',
    }).expect(400);
    await post({
      type: 'payment',
      amountMinor: 1000,
      occurredOn: '2099-01-01',
      description: 'İleri',
    }).expect(400);
    await post(
      { type: 'payment', amountMinor: 1000, occurredOn: '2026-12-01', description: 'x y' },
      'a.chef',
    ).expect(403);
    const wrong = await post({
      type: 'payment',
      amountMinor: 999,
      occurredOn: '2026-12-02',
      description: 'Yanlış kayıt',
    }).expect(201);

    const ledger = wrong.body;
    expect(ledger).toMatchObject({ invoicedMinor: 150000, paidMinor: 30999, balanceMinor: 119001 });
    const wrongId = ledger.transactions[0].id;
    const after = await request(server)
      .post(`${API}/supplier-transactions/${wrongId}/void`)
      .set(as('a.owner'))
      .send({ reason: 'Yanlış tutar' })
      .expect(200);
    expect(after.body).toMatchObject({ balanceMinor: 120000, overdueMinor: 70000 });
    await request(server)
      .post(`${API}/supplier-transactions/${wrongId}/void`)
      .set(as('a.owner'))
      .send({ reason: 'Tekrar' })
      .expect(409);
    await expect(db.supplierTransaction.delete({ where: { id: wrongId } })).rejects.toThrow();

    const balances = await request(server)
      .get(`${API}/suppliers/balances`)
      .set(as('a.owner'))
      .expect(200);
    expect(balances.body).toEqual([
      expect.objectContaining({
        supplierId: ids.supplier,
        balanceMinor: 120000,
        overdueMinor: 70000,
      }),
    ]);
    const full = await request(server)
      .get(`${API}/suppliers/${ids.supplier}/ledger?includeVoided=true`)
      .set(as('a.owner'))
      .expect(200);
    expect(full.body.transactions).toHaveLength(4);
    await request(server)
      .get(`${API}/suppliers/${ids.supplier}/ledger`)
      .set(as('b.owner'))
      .expect(404);
  });
});
