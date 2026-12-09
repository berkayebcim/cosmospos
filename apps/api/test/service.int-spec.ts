import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API, bearer, createTenant, freshIp, login, type TenantFixture } from './fixtures.js';
import { createTestApp, createTestPrisma } from './helpers.js';

interface Board {
  tables: {
    id: string;
    number: number;
    status: string;
    orderCount: number;
    totalMinor: number;
    readyCount: number;
    openCalls: number;
  }[];
  deliveries: {
    id: string;
    orderId: string;
    name: string;
    status: string;
    station: string;
    pickedUpBy: string | null;
  }[];
  calls: { id: string; reason: string; status: string; table: { number: number } }[];
}

describe('Phase 8 waiter screen: deliveries, calls, staff menu (integration)', () => {
  let app: INestApplication;
  let server: ReturnType<INestApplication['getHttpServer']>;
  const db = createTestPrisma();
  let a: TenantFixture;
  let b: TenantFixture;
  const t: Record<string, string> = {};
  const as = (key: string) => bearer(t[key]!);
  const ids: Record<string, string> = {};
  let token = '';
  let branch = '';

  const board = async (key = 'a.waiter') =>
    (await request(server).get(`${API}/branches/${branch}/service`).set(as(key)).expect(200))
      .body as Board;
  const readyAll = async (orderId: string) => {
    const tickets = await db.kitchenTicket.findMany({ where: { orderId }, select: { id: true } });
    for (const tk of tickets) {
      await request(server)
        .post(`${API}/kitchen/tickets/${tk.id}/ready`)
        .set(as('a.owner'))
        .send({})
        .expect(200);
    }
  };

  beforeAll(async () => {
    app = await createTestApp();
    server = app.getHttpServer();
    a = await createTenant(db, {
      plan: 'pro',
      branches: 2,
      users: {
        owner: { role: 'owner' },
        waiter: { role: 'waiter', branch: 0 },
        waiter2: { role: 'waiter', branch: 1 },
        cook: { role: 'kitchen_staff', branch: 0 },
      },
    });
    b = await createTenant(db, { plan: 'pro', branches: 1, users: { owner: { role: 'owner' } } });
    for (const [key, user] of Object.entries(a.users))
      t[`a.${key}`] = (await login(app, user.email)).accessToken;
    t['b.owner'] = (await login(app, b.users.owner!.email)).accessToken;
    branch = a.branches[0]!.id;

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
          taxRateBps: 1000,
          stationType: 'hot',
        },
      })
    ).id;
    ids.cola = (
      await db.product.create({
        data: {
          tenantId,
          categoryId: cat.id,
          name: 'Kola',
          slug: 'kola',
          basePriceMinor: 6000,
          taxRateBps: 1000,
          stationType: 'beverage',
        },
      })
    ).id;
    const table = (
      await request(server)
        .post(`${API}/branches/${branch}/tables`)
        .set(as('a.owner'))
        .send({ number: 7, capacity: 4, areaId: null, posX: 0, posY: 0, width: 2, height: 2 })
        .expect(201)
    ).body as { id: string; qr: { token: string } };
    ids.table = table.id;
    token = table.qr.token;
  });

  afterAll(async () => {
    await app?.close();
    await db.$disconnect();
  });

  it('serves the branch menu to staff and lets a waiter take an order at the table', async () => {
    const menu = await request(server)
      .get(`${API}/branches/${branch}/order-menu`)
      .set(as('a.waiter'))
      .expect(200);
    expect(menu.body.products.map((p: { name: string }) => p.name).sort()).toEqual([
      'Burger',
      'Kola',
    ]);
    expect(menu.body.table).toBeUndefined();
    await request(server).get(`${API}/branches/${branch}/order-menu`).set(as('a.cook')).expect(403);
    await request(server)
      .get(`${API}/branches/${branch}/order-menu`)
      .set(as('a.waiter2'))
      .expect(404);

    const order = await request(server)
      .post(`${API}/branches/${branch}/orders`)
      .set(as('a.waiter'))
      .send({
        idempotencyKey: randomUUID(),
        tableId: ids.table,
        source: 'waiter',
        items: [
          { productId: ids.burger, quantity: 2 },
          { productId: ids.cola, quantity: 2 },
        ],
      })
      .expect(201);
    ids.order = order.body.id;
    const kb = await board();
    const tb = kb.tables.find((x) => x.id === ids.table)!;
    expect(tb).toMatchObject({
      status: 'preparing',
      orderCount: 1,
      totalMinor: 72000,
      readyCount: 0,
    });
  });

  it('moves ready items through pick-up and service, ending the order as served', async () => {
    await readyAll(ids.order!);
    let kb = await board();
    const mine = kb.deliveries.filter((d) => d.orderId === ids.order);
    expect(mine.map((d) => d.name).sort()).toEqual(['Burger', 'Kola']);
    expect(mine.every((d) => d.status === 'ready')).toBe(true);
    expect(kb.tables.find((x) => x.id === ids.table)).toMatchObject({
      status: 'awaiting_service',
      readyCount: 2,
    });

    const burger = mine.find((d) => d.name === 'Burger')!;
    const cola = mine.find((d) => d.name === 'Kola')!;
    await request(server)
      .post(`${API}/service/deliveries/actions`)
      .set(as('a.waiter'))
      .send({ action: 'pickup', ids: [burger.id] })
      .expect(200);
    await request(server)
      .post(`${API}/service/deliveries/actions`)
      .set(as('a.waiter'))
      .send({ action: 'pickup', ids: [burger.id] })
      .expect(409);
    kb = await board();
    expect(kb.deliveries.find((d) => d.id === burger.id)).toMatchObject({
      status: 'picked_up',
      pickedUpBy: expect.any(String),
    });

    // Serving both: the cola goes straight from the pass to the table.
    const served = await request(server)
      .post(`${API}/service/deliveries/actions`)
      .set(as('a.waiter'))
      .send({ action: 'serve', ids: [burger.id, cola.id] })
      .expect(200);
    expect(served.body).toEqual({ updated: 2 });

    const order = await db.order.findUniqueOrThrow({ where: { id: ids.order } });
    expect(order.status).toBe('served');
    expect(order.servedAt).not.toBeNull();
    const history = await db.orderStatusHistory.findMany({
      where: { orderId: ids.order, orderItemId: null },
      orderBy: { createdAt: 'asc' },
    });
    expect(history.map((h) => h.toStatus).slice(-3)).toEqual(['ready', 'picked_up', 'served']);
    const colaDelivery = await db.serviceDelivery.findUniqueOrThrow({ where: { id: cola.id } });
    expect(colaDelivery.pickedUpAt).not.toBeNull();
    expect((await db.diningTable.findUniqueOrThrow({ where: { id: ids.table } })).status).toBe(
      'open_check',
    );
    kb = await board();
    expect(kb.deliveries.some((d) => d.orderId === ids.order)).toBe(false);
  });

  it('records guest calls once per reason and lets the waiter handle them', async () => {
    const call = () =>
      request(server)
        .post(`${API}/public/qr/${token}/calls`)
        .set('X-Forwarded-For', freshIp())
        .send({ guestKey: 'guest-device-service-1', reason: 'bill' });
    const first = await call().expect(201);
    const again = await call().expect(201);
    expect(again.body.id).toBe(first.body.id);
    await request(server)
      .post(`${API}/public/qr/${token}/calls`)
      .set('X-Forwarded-For', freshIp())
      .send({ guestKey: 'guest-device-service-1', reason: 'waiter', note: 'Peçete' })
      .expect(201);
    await request(server)
      .post(`${API}/public/qr/${token}/calls`)
      .set('X-Forwarded-For', freshIp())
      .send({ guestKey: 'guest-device-service-1', reason: 'dance' })
      .expect(400);

    let kb = await board();
    expect(kb.calls.map((c) => c.reason).sort()).toEqual(['bill', 'waiter']);
    expect(kb.tables.find((x) => x.id === ids.table)!.openCalls).toBe(2);

    const guest = await request(server)
      .get(`${API}/public/qr/${token}/calls`)
      .set('X-Forwarded-For', freshIp())
      .expect(200);
    expect(guest.body).toHaveLength(2);
    expect(JSON.stringify(guest.body)).not.toContain('acknowledgedBy');

    const ack = await request(server)
      .post(`${API}/service/calls/${first.body.id}/actions`)
      .set(as('a.waiter'))
      .send({ action: 'acknowledge' })
      .expect(200);
    expect(ack.body.status).toBe('acknowledged');
    expect(ack.body.acknowledgedBy).toBeTruthy();
    await request(server)
      .post(`${API}/service/calls/${first.body.id}/actions`)
      .set(as('a.waiter'))
      .send({ action: 'acknowledge' })
      .expect(409);
    await request(server)
      .post(`${API}/service/calls/${first.body.id}/actions`)
      .set(as('a.waiter'))
      .send({ action: 'resolve' })
      .expect(200);
    await request(server)
      .post(`${API}/service/calls/${first.body.id}/actions`)
      .set(as('a.waiter'))
      .send({ action: 'resolve' })
      .expect(409);

    kb = await board();
    expect(kb.calls.map((c) => c.reason)).toEqual(['waiter']);
    // A resolved reason can be called again.
    const fresh = await call().expect(201);
    expect(fresh.body.id).not.toBe(first.body.id);
  });

  it('keeps the waiter screen inside its branch and tenant', async () => {
    const kb = await board();
    const callId = kb.calls[0]!.id;
    await request(server).get(`${API}/branches/${branch}/service`).set(as('a.waiter2')).expect(404);
    await request(server).get(`${API}/branches/${branch}/service`).set(as('b.owner')).expect(404);
    await request(server).get(`${API}/branches/${branch}/service`).set(as('a.cook')).expect(403);
    await request(server)
      .post(`${API}/service/calls/${callId}/actions`)
      .set(as('a.waiter2'))
      .send({ action: 'resolve' })
      .expect(404);
    await request(server)
      .post(`${API}/service/calls/${callId}/actions`)
      .set(as('b.owner'))
      .send({ action: 'resolve' })
      .expect(404);

    const order = await request(server)
      .post(`${API}/branches/${branch}/orders`)
      .set(as('a.owner'))
      .send({
        idempotencyKey: randomUUID(),
        tableId: ids.table,
        source: 'waiter',
        items: [{ productId: ids.cola, quantity: 1 }],
      })
      .expect(201);
    await readyAll(order.body.id);
    const delivery = (await board()).deliveries.find((d) => d.orderId === order.body.id)!;
    for (const key of ['a.waiter2', 'b.owner']) {
      await request(server)
        .post(`${API}/service/deliveries/actions`)
        .set(as(key))
        .send({ action: 'serve', ids: [delivery.id] })
        .expect(404);
    }
    await request(server)
      .post(`${API}/service/deliveries/actions`)
      .set(as('a.cook'))
      .send({ action: 'serve', ids: [delivery.id] })
      .expect(403);
  });
});
