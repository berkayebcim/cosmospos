import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API, bearer, createTenant, login, type TenantFixture } from './fixtures.js';
import { createTestApp, createTestPrisma } from './helpers.js';

describe('Table move and merge (integration)', () => {
  let app: INestApplication;
  let server: ReturnType<INestApplication['getHttpServer']>;
  const db = createTestPrisma();
  let a: TenantFixture;
  const t: Record<string, string> = {};
  const as = (k: string) => bearer(t[k]!);
  const ids: Record<string, string> = {};
  let branch = '';

  const table = async (number: number) =>
    (
      await request(server)
        .post(`${API}/branches/${branch}/tables`)
        .set(as('owner'))
        .send({ number, capacity: 4, areaId: null, posX: number * 3, posY: 0, width: 2, height: 2 })
        .expect(201)
    ).body.id as string;
  const order = async (tableId: string, qty = 1) =>
    (
      await request(server)
        .post(`${API}/branches/${branch}/orders`)
        .set(as('waiter'))
        .send({
          idempotencyKey: randomUUID(),
          tableId,
          source: 'waiter',
          items: [{ productId: ids.tea, quantity: qty }],
        })
        .expect(201)
    ).body.id as string;
  const transfer = (from: string, to: string, key = 'waiter') =>
    request(server)
      .post(`${API}/branches/${branch}/tables/${from}/transfer`)
      .set(as(key))
      .send({ targetTableId: to });
  const sessionOf = async (tableId: string) =>
    db.tableSession.findFirst({ where: { tableId, status: 'open' } });

  beforeAll(async () => {
    app = await createTestApp();
    server = app.getHttpServer();
    a = await createTenant(db, {
      plan: 'pro',
      branches: 1,
      users: {
        owner: { role: 'owner' },
        waiter: { role: 'waiter', branch: 0 },
        kitchen: { role: 'kitchen_staff', branch: 0 },
        cashier: { role: 'cashier', branch: 0 },
      },
    });
    for (const [k, u] of Object.entries(a.users)) t[k] = (await login(app, u.email)).accessToken;
    branch = a.branches[0]!.id;
    const cat = await db.category.create({ data: { tenantId: a.tenantId, name: 'İçecek' } });
    ids.tea = (
      await db.product.create({
        data: {
          tenantId: a.tenantId,
          categoryId: cat.id,
          name: 'Çay',
          slug: 'cay',
          basePriceMinor: 2000,
          stationType: 'beverage',
        },
      })
    ).id;
    for (const n of [1, 2, 3, 4]) ids[`t${n}`] = await table(n);
  });

  afterAll(async () => {
    await app.close();
    await db.$disconnect();
  });

  it('validates and authorizes', async () => {
    await transfer(ids.t1!, ids.t1!).expect(400);
    await transfer(ids.t1!, ids.t2!).expect(409); // nothing open
    await order(ids.t1!);
    await transfer(ids.t1!, ids.t2!, 'kitchen').expect(403);
    await transfer(ids.t1!, randomUUID()).expect(404);
  });

  it('moves the open bill to an empty table', async () => {
    const before = await sessionOf(ids.t1!);
    const res = await transfer(ids.t1!, ids.t2!).expect(200);
    expect(res.body).toMatchObject({ mode: 'moved', sessionId: before!.id });
    expect(await sessionOf(ids.t1!)).toBeNull();
    expect((await sessionOf(ids.t2!))!.id).toBe(before!.id);
    const orders = await db.order.findMany({ where: { tableSessionId: before!.id } });
    expect(orders.every((o) => o.tableId === ids.t2)).toBe(true);
    const [t1, t2] = await Promise.all([
      db.diningTable.findUniqueOrThrow({ where: { id: ids.t1! } }),
      db.diningTable.findUniqueOrThrow({ where: { id: ids.t2! } }),
    ]);
    expect(t1.status).toBe('available');
    expect(t2.status).not.toBe('available');
  });

  it('merges into the target bill and sums the totals', async () => {
    await order(ids.t3!, 2); // 2 × 20 TL
    const target = (await sessionOf(ids.t2!))!;
    const source = (await sessionOf(ids.t3!))!;
    const res = await transfer(ids.t3!, ids.t2!).expect(200);
    expect(res.body).toEqual({ mode: 'merged', sessionId: target.id, separateChecks: 0 });
    const s = await db.tableSession.findUniqueOrThrow({ where: { id: source.id } });
    expect(s).toMatchObject({ status: 'merged', mergedIntoId: target.id });
    const open = await db.check.findMany({
      where: { tableSessionId: target.id, status: { in: ['open', 'partially_paid'] } },
    });
    expect(open).toHaveLength(1);
    expect(open[0]!.totalMinor).toBe(6000);
    const voided = await db.check.findFirst({ where: { mergedIntoId: open[0]!.id } });
    expect(voided).toMatchObject({ status: 'void', totalMinor: 0 });
    expect(
      await db.auditLog.count({ where: { action: 'table.session_merged', entityId: source.id } }),
    ).toBe(1);
  });

  it('keeps a partly paid bill separate when merging', async () => {
    const o = await order(ids.t4!, 3);
    const checkId = (await db.order.findUniqueOrThrow({ where: { id: o } })).checkId!;
    await request(server)
      .post(`${API}/checks/${checkId}/payments`)
      .set(as('cashier'))
      .send({ idempotencyKey: randomUUID(), method: 'cash', amountMinor: 1000, tipMinor: 0 })
      .expect(200);
    const res = await transfer(ids.t4!, ids.t2!).expect(200);
    expect(res.body.separateChecks).toBe(1);
    const paid = await db.check.findUniqueOrThrow({ where: { id: checkId } });
    expect(paid).toMatchObject({ paidMinor: 1000, totalMinor: 6000, status: 'partially_paid' });
    expect(paid.tableSessionId).toBe(res.body.sessionId);
  });
});
