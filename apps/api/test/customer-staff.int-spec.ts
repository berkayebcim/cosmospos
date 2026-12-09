import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API, bearer, createTenant, login, type TenantFixture } from './fixtures.js';
import { createTestApp, createTestPrisma } from './helpers.js';
import { localDay } from '../src/pos/day-range.js';

describe('Customer card at the till and staff performance (integration)', () => {
  let app: INestApplication;
  let server: ReturnType<INestApplication['getHttpServer']>;
  const db = createTestPrisma();
  let a: TenantFixture;
  let b: TenantFixture;
  const t: Record<string, string> = {};
  const as = (k: string) => bearer(t[k]!);
  let branch = '';
  let product = '';
  let customer = '';

  const sell = async () => {
    const o = await request(server)
      .post(`${API}/branches/${branch}/orders`)
      .set(as('a.cashier'))
      .send({
        idempotencyKey: randomUUID(),
        tableId: null,
        source: 'pos',
        items: [{ productId: product, quantity: 2 }],
      })
      .expect(201);
    return o.body as { id: string; checkId: string };
  };

  beforeAll(async () => {
    app = await createTestApp();
    server = app.getHttpServer();
    a = await createTenant(db, {
      plan: 'pro',
      branches: 1,
      users: {
        owner: { role: 'owner' },
        cashier: { role: 'cashier', branch: 0 },
        kitchen: { role: 'kitchen_staff', branch: 0 },
      },
    });
    b = await createTenant(db, { plan: 'pro', branches: 1, users: { owner: { role: 'owner' } } });
    for (const [k, u] of Object.entries(a.users))
      t[`a.${k}`] = (await login(app, u.email)).accessToken;
    t['b.owner'] = (await login(app, b.users.owner!.email)).accessToken;
    branch = a.branches[0]!.id;
    const cat = await db.category.create({ data: { tenantId: a.tenantId, name: 'Tost' } });
    product = (
      await db.product.create({
        data: {
          tenantId: a.tenantId,
          categoryId: cat.id,
          name: 'Kaşarlı tost',
          slug: 'tost',
          basePriceMinor: 9000,
        },
      })
    ).id;
    customer = (
      await request(server)
        .post(`${API}/customers`)
        .set(as('a.owner'))
        .send({ fullName: 'Ayşe Demir', phone: '+905551112233' })
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    await app.close();
    await db.$disconnect();
  });

  it('links a customer to the check and counts visits', async () => {
    const first = await sell();
    await request(server)
      .post(`${API}/checks/${first.checkId}/customer`)
      .set(as('a.kitchen'))
      .send({ customerId: customer })
      .expect(403);
    await request(server)
      .post(`${API}/checks/${first.checkId}/customer`)
      .set(as('a.cashier'))
      .send({ customerId: randomUUID() })
      .expect(404);
    const linked = await request(server)
      .post(`${API}/checks/${first.checkId}/customer`)
      .set(as('a.cashier'))
      .send({ customerId: customer })
      .expect(200);
    expect(linked.body.customer).toMatchObject({ id: customer, visits: 1, spentMinor: 18000 });
    expect((await db.order.findUniqueOrThrow({ where: { id: first.id } })).customerId).toBe(
      customer,
    );

    const second = await sell();
    await request(server)
      .post(`${API}/checks/${second.checkId}/customer`)
      .set(as('a.cashier'))
      .send({ customerId: customer })
      .expect(200);
    const card = await request(server)
      .get(`${API}/customers/${customer}`)
      .set(as('a.owner'))
      .expect(200);
    expect(card.body.stats).toMatchObject({
      visits: 2,
      spentMinor: 36000,
      averageMinor: 18000,
      topProducts: [{ name: 'Kaşarlı tost', quantity: 4 }],
    });

    const unlinked = await request(server)
      .post(`${API}/checks/${second.checkId}/customer`)
      .set(as('a.cashier'))
      .send({ customerId: null })
      .expect(200);
    expect(unlinked.body.customer).toBeNull();
    await request(server)
      .post(`${API}/checks/${first.checkId}/customer`)
      .set(as('b.owner'))
      .send({ customerId: null })
      .expect(404);
  });

  it('reports orders per staff member', async () => {
    const today = localDay();
    const r = await request(server)
      .get(`${API}/reports/financial?from=${today}&to=${today}`)
      .set(as('a.owner'))
      .expect(200);
    const cashier = r.body.byStaff.find(
      (s: { userId: string }) => s.userId === a.users.cashier!.id,
    );
    expect(cashier).toMatchObject({
      orders: 2,
      amountMinor: 36000,
      averageMinor: 18000,
      served: 0,
    });
  });
});
