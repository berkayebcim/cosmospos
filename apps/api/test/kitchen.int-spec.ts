import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API, bearer, createTenant, freshIp, login, type TenantFixture } from './fixtures.js';
import { createTestApp, createTestPrisma } from './helpers.js';

interface Ticket {
  id: string;
  orderId: string;
  status: string;
  station: { name: string; type: string };
  items: { id: string; name: string; status: string; added: string[] }[];
}

describe('Phase 7 kitchen display: routing, start, ready (integration)', () => {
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

  const staffOrder = (items: unknown[], tableId: string | null = ids.table2!) =>
    request(server)
      .post(`${API}/branches/${branch}/orders`)
      .set(as('a.owner'))
      .send({ idempotencyKey: randomUUID(), tableId, source: 'waiter', items })
      .expect(201);
  const board = async (key = 'a.cook', query = '') =>
    (
      await request(server)
        .get(`${API}/branches/${branch}/kitchen${query}`)
        .set(as(key))
        .expect(200)
    ).body as {
      stations: { id: string; name: string; type: string }[];
      pending: { orderId: string }[];
      tickets: Ticket[];
      recent: Ticket[];
    };

  beforeAll(async () => {
    app = await createTestApp();
    server = app.getHttpServer();
    a = await createTenant(db, {
      plan: 'pro',
      branches: 2,
      users: {
        owner: { role: 'owner' },
        cook: { role: 'kitchen_staff', branch: 0 },
        cook2: { role: 'kitchen_staff', branch: 1 },
        waiter: { role: 'waiter', branch: 0 },
      },
    });
    b = await createTenant(db, { plan: 'pro', branches: 1, users: { owner: { role: 'owner' } } });
    for (const [key, user] of Object.entries(a.users))
      t[`a.${key}`] = (await login(app, user.email)).accessToken;
    t['b.owner'] = (await login(app, b.users.owner!.email)).accessToken;
    branch = a.branches[0]!.id;

    const tenantId = a.tenantId;
    const cat = await db.category.create({ data: { tenantId, name: 'Ana' } });
    const mk = (
      name: string,
      slug: string,
      stationType: 'hot' | 'beverage' | 'other',
      price: number,
    ) =>
      db.product.create({
        data: {
          tenantId,
          categoryId: cat.id,
          name,
          slug,
          basePriceMinor: price,
          taxRateBps: 1000,
          stationType,
        },
      });
    ids.burger = (await mk('Burger', 'burger', 'hot', 30000)).id;
    ids.fries = (await mk('Patates', 'patates', 'hot', 9000)).id;
    ids.cola = (await mk('Kola', 'kola', 'beverage', 6000)).id;
    ids.misc = (await mk('Servis ekmeği', 'ekmek', 'other', 1000)).id;
    const table = async (number: number) =>
      (
        await request(server)
          .post(`${API}/branches/${branch}/tables`)
          .set(as('a.owner'))
          .send({
            number,
            capacity: 4,
            areaId: null,
            posX: number * 2,
            posY: 0,
            width: 2,
            height: 2,
          })
          .expect(201)
      ).body as { id: string; qr: { token: string } };
    const t1 = await table(1);
    ids.table1 = t1.id;
    token = t1.qr.token;
    ids.table2 = (await table(2)).id;
  });

  afterAll(async () => {
    await app?.close();
    await db.$disconnect();
  });

  it('creates default stations and routes an accepted order to one ticket per station', async () => {
    const order = await staffOrder([
      { productId: ids.burger, quantity: 2 },
      { productId: ids.fries, quantity: 1 },
      { productId: ids.cola, quantity: 2 },
      { productId: ids.misc, quantity: 1 },
    ]);
    ids.order = order.body.id;
    const kds = await board();
    expect(kds.stations.map((s) => s.type)).toEqual(['hot', 'cold', 'beverage', 'dessert']);
    const mine = kds.tickets.filter((x) => x.orderId === ids.order);
    expect(mine.map((x) => x.station.type).sort()).toEqual(['beverage', 'hot']);
    const hot = mine.find((x) => x.station.type === 'hot')!;
    // "other" items fall back to the first active station.
    expect(hot.items.map((i) => i.name).sort()).toEqual(['Burger', 'Patates', 'Servis ekmeği']);
    expect(hot.status).toBe('accepted');
    ids.hotTicket = hot.id;
    ids.barTicket = mine.find((x) => x.station.type === 'beverage')!.id;

    const hotStation = kds.stations.find((s) => s.type === 'hot')!.id;
    const filtered = await board('a.cook', `?stationId=${hotStation}`);
    expect(filtered.tickets.every((x) => x.station.type === 'hot')).toBe(true);
  });

  it('moves order and table status as the kitchen works', async () => {
    const start = await request(server)
      .post(`${API}/kitchen/tickets/${ids.hotTicket}/start`)
      .set(as('a.cook'))
      .expect(200);
    expect(start.body.status).toBe('preparing');
    await request(server)
      .post(`${API}/kitchen/tickets/${ids.hotTicket}/start`)
      .set(as('a.cook'))
      .expect(409);
    let order = await db.order.findUniqueOrThrow({ where: { id: ids.order } });
    expect(order.status).toBe('preparing');

    // One item ready → partially ready.
    const burgerItem = start.body.items.find((i: { name: string }) => i.name === 'Burger');
    const partial = await request(server)
      .post(`${API}/kitchen/tickets/${ids.hotTicket}/ready`)
      .set(as('a.cook'))
      .send({ itemIds: [burgerItem.id] })
      .expect(200);
    expect(partial.body.status).toBe('partially_ready');
    order = await db.order.findUniqueOrThrow({ where: { id: ids.order } });
    expect(order.status).toBe('partially_ready');
    await request(server)
      .post(`${API}/kitchen/tickets/${ids.hotTicket}/ready`)
      .set(as('a.cook'))
      .send({ itemIds: [burgerItem.id] })
      .expect(409);

    // Rest of the hot ticket, then the bar ticket (never started: ready directly).
    await request(server)
      .post(`${API}/kitchen/tickets/${ids.hotTicket}/ready`)
      .set(as('a.cook'))
      .send({})
      .expect(200);
    order = await db.order.findUniqueOrThrow({ where: { id: ids.order } });
    expect(order.status).toBe('partially_ready');
    const bar = await request(server)
      .post(`${API}/kitchen/tickets/${ids.barTicket}/ready`)
      .set(as('a.cook'))
      .send({})
      .expect(200);
    expect(bar.body.status).toBe('ready');

    order = await db.order.findUniqueOrThrow({ where: { id: ids.order } });
    expect(order.status).toBe('ready');
    expect(order.readyAt).not.toBeNull();
    const history = await db.orderStatusHistory.findMany({
      where: { orderId: ids.order, orderItemId: null },
      orderBy: { createdAt: 'asc' },
    });
    expect(history.map((h) => h.toStatus)).toEqual([
      'placed',
      'pending_acceptance',
      'accepted',
      'preparing',
      'partially_ready',
      'ready',
    ]);
    expect(
      await db.orderStatusHistory.count({
        where: { orderId: ids.order, NOT: { orderItemId: null } },
      }),
    ).toBe(4);
    expect(await db.serviceDelivery.count({ where: { orderItem: { orderId: ids.order } } })).toBe(
      4,
    );
    expect((await db.diningTable.findUniqueOrThrow({ where: { id: ids.table2 } })).status).toBe(
      'awaiting_service',
    );

    const kds = await board();
    expect(kds.tickets.some((x) => x.orderId === ids.order)).toBe(false);
    expect(kds.recent.filter((x) => x.orderId === ids.order)).toHaveLength(2);
  });

  it('shows QR orders awaiting acceptance and routes them once accepted', async () => {
    const res = await request(server)
      .post(`${API}/public/qr/${token}/orders`)
      .set('X-Forwarded-For', freshIp())
      .send({
        idempotencyKey: randomUUID(),
        guestKey: 'guest-device-kitchen-1',
        items: [{ productId: ids.cola, quantity: 1 }],
      })
      .expect(201);
    let kds = await board();
    expect(kds.pending.map((p) => p.orderId)).toContain(res.body.id);
    expect(kds.tickets.some((x) => x.orderId === res.body.id)).toBe(false);
    await request(server)
      .post(`${API}/orders/${res.body.id}/actions`)
      .set(as('a.cook'))
      .send({ action: 'accept' })
      .expect(200);
    kds = await board();
    expect(kds.pending.map((p) => p.orderId)).not.toContain(res.body.id);
    expect(kds.tickets.filter((x) => x.orderId === res.body.id)).toHaveLength(1);
  });

  it('cancels kitchen tickets when an order is cancelled', async () => {
    const order = await staffOrder([{ productId: ids.burger, quantity: 1 }]);
    await request(server)
      .post(`${API}/orders/${order.body.id}/actions`)
      .set(as('a.owner'))
      .send({ action: 'cancel', reason: 'Masa vazgeçti' })
      .expect(200);
    const tickets = await db.kitchenTicket.findMany({
      where: { orderId: order.body.id },
      include: { items: true },
    });
    expect(tickets.every((x) => x.status === 'cancelled')).toBe(true);
    expect(tickets.flatMap((x) => x.items).every((i) => i.status === 'cancelled')).toBe(true);
    await request(server)
      .post(`${API}/kitchen/tickets/${tickets[0]!.id}/start`)
      .set(as('a.cook'))
      .expect(409);
  });

  it('manages stations with branch permissions', async () => {
    const created = await request(server)
      .post(`${API}/branches/${branch}/stations`)
      .set(as('a.owner'))
      .send({ name: 'Izgara', type: 'hot', warnAfterMinutes: 10 })
      .expect(201);
    expect(created.body).toMatchObject({ name: 'Izgara', soundEnabled: true, isActive: true });
    await request(server)
      .post(`${API}/branches/${branch}/stations`)
      .set(as('a.owner'))
      .send({ name: 'Izgara', type: 'hot' })
      .expect(409);
    await request(server)
      .post(`${API}/branches/${branch}/stations`)
      .set(as('a.cook'))
      .send({ name: 'X', type: 'hot' })
      .expect(403);

    // Deactivate everything: the last active station must stay.
    const list = (
      await request(server).get(`${API}/branches/${branch}/stations`).set(as('a.cook')).expect(200)
    ).body as {
      id: string;
      name: string;
      type: string;
    }[];
    let last = 0;
    for (const s of list) {
      const res = await request(server)
        .patch(`${API}/branches/${branch}/stations/${s.id}`)
        .set(as('a.owner'))
        .send({ name: s.name, type: s.type, isActive: false });
      last = res.status;
    }
    expect(last).toBe(409);
    expect(
      await db.auditLog.count({
        where: { tenantId: a.tenantId, action: 'kitchen_station.updated' },
      }),
    ).toBe(list.length - 1);
  });

  it('isolates the kitchen between branches and tenants', async () => {
    await request(server).get(`${API}/branches/${branch}/kitchen`).set(as('a.waiter')).expect(403);
    await request(server).get(`${API}/branches/${branch}/kitchen`).set(as('a.cook2')).expect(404);
    await request(server).get(`${API}/branches/${branch}/kitchen`).set(as('b.owner')).expect(404);
    await request(server)
      .post(`${API}/kitchen/tickets/${ids.hotTicket}/start`)
      .set(as('b.owner'))
      .expect(404);
    await request(server)
      .post(`${API}/kitchen/tickets/${ids.barTicket}/ready`)
      .set(as('a.cook2'))
      .send({})
      .expect(404);
  });
});
