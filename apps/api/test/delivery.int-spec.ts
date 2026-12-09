import { createHmac, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API, bearer, createTenant, login, type TenantFixture } from './fixtures.js';
import { EntitlementsService } from '../src/tenancy/entitlements.service.js';
import { createTestApp, createTestPrisma } from './helpers.js';

/**
 * Signed test payloads go through the real webhook code path; they are created
 * only inside throwaway test tenants and never touch real platform accounts.
 */
describe('Delivery platform channels (integration)', () => {
  let app: INestApplication;
  let server: ReturnType<INestApplication['getHttpServer']>;
  const db = createTestPrisma();
  let a: TenantFixture;
  let b: TenantFixture;
  const t: Record<string, string> = {};
  const as = (key: string) => bearer(t[key]!);
  const ids: Record<string, string> = {};
  let secret = '';
  let branch = '';

  const sign = (body: string, ts = Math.floor(Date.now() / 1000), key = secret) => ({
    'content-type': 'application/json',
    'x-cosmospos-timestamp': String(ts),
    'x-cosmospos-signature': `sha256=${createHmac('sha256', key).update(`${ts}.${body}`).digest('hex')}`,
  });
  const hook = (body: object, headers?: Record<string, string>) => {
    const raw = JSON.stringify(body);
    return request(server)
      .post(`${API}/webhooks/delivery/${ids.channel}`)
      .set(headers ?? sign(raw))
      .send(raw);
  };
  const order = (externalOrderId: string, extra: object = {}) => ({
    event: 'order.created',
    externalOrderId,
    items: [{ externalCode: 'YS-BURGER', quantity: 2 }],
    totalMinor: 58000,
    delivery: {
      customerName: 'Test Müşteri',
      phone: null,
      address: 'Test adresi',
      courier: 'platform',
    },
    ...extra,
  });

  beforeAll(async () => {
    app = await createTestApp();
    server = app.getHttpServer();
    a = await createTenant(db, {
      plan: 'pro',
      branches: 1,
      users: { owner: { role: 'owner' }, waiter: { role: 'waiter', branch: 0 } },
    });
    b = await createTenant(db, {
      plan: 'starter',
      branches: 1,
      users: { owner: { role: 'owner' } },
    });
    for (const [key, user] of Object.entries(a.users))
      t[`a.${key}`] = (await login(app, user.email)).accessToken;
    t['b.owner'] = (await login(app, b.users.owner!.email)).accessToken;
    branch = a.branches[0]!.id;
    const cat = await db.category.create({ data: { tenantId: a.tenantId, name: 'Ana' } });
    ids.burger = (
      await db.product.create({
        data: {
          tenantId: a.tenantId,
          categoryId: cat.id,
          name: 'Burger',
          slug: 'burger',
          basePriceMinor: 30000,
          stationType: 'hot',
        },
      })
    ).id;
  });

  afterAll(async () => {
    await app.close();
    await db.$disconnect();
  });

  it('is a paid module and needs delivery.manage', async () => {
    await request(server).get(`${API}/delivery/board`).set(as('b.owner')).expect(403);
    await request(server)
      .post(`${API}/delivery/channels`)
      .set(as('a.waiter'))
      .send({ branchId: branch, provider: 'yemeksepeti', externalStoreId: 'X' })
      .expect(403);
  });

  it('creates a channel; credentials and webhook secret are stored encrypted', async () => {
    const res = await request(server)
      .post(`${API}/delivery/channels`)
      .set(as('a.owner'))
      .send({
        branchId: branch,
        provider: 'yemeksepeti',
        externalStoreId: 'ys-store-1',
        credentials: { clientId: 'test-id', clientSecret: 'test-secret-value' },
      })
      .expect(201);
    ids.channel = res.body.channel.id;
    secret = res.body.webhookSecret;
    expect(secret).toMatch(/^whsec_/);
    expect(res.body.channel).toMatchObject({
      hasCredentials: true,
      officialAdapter: false,
      status: 'pending',
    });
    const row = await db.deliveryChannel.findUniqueOrThrow({ where: { id: ids.channel } });
    expect(Buffer.from(row.encryptedCredentials!).toString('latin1')).not.toContain(
      'test-secret-value',
    );
    expect(Buffer.from(row.encryptedWebhookSecret).toString('latin1')).not.toContain(secret);
    await request(server)
      .post(`${API}/delivery/channels`)
      .set(as('a.owner'))
      .send({ branchId: branch, provider: 'yemeksepeti', externalStoreId: 'dup' })
      .expect(409);
  });

  it('rejects unsigned, mis-signed and stale webhooks', async () => {
    const raw = JSON.stringify(order('E-1'));
    await request(server).post(`${API}/webhooks/delivery/${ids.channel}`).send(raw).expect(401);
    await hook(order('E-1'), sign(raw, undefined, 'whsec_wrong')).expect(401);
    await hook(order('E-1'), sign(raw, Math.floor(Date.now() / 1000) - 3600)).expect(401);
    await request(server)
      .post(`${API}/webhooks/delivery/${randomUUID()}`)
      .set(sign(raw))
      .send(raw)
      .expect(401);
  });

  it('refuses orders with unmapped products and records the channel error', async () => {
    const res = await hook(order('E-1')).expect(422);
    expect(res.body.message).toContain('YS-BURGER');
    const row = await db.deliveryChannel.findUniqueOrThrow({ where: { id: ids.channel } });
    expect(row.lastError).toContain('YS-BURGER');
    expect(await db.order.count({ where: { channelId: ids.channel } })).toBe(0);
  });

  it('maps products, then a signed order enters the normal flow once (idempotent)', async () => {
    await request(server)
      .put(`${API}/delivery/channels/${ids.channel}/mappings`)
      .set(as('a.owner'))
      .send({ rows: [{ externalCode: 'YS-BURGER', productId: ids.burger }] })
      .expect(200);
    const first = await hook(order('E-1')).expect(200);
    expect(first.body.status).toBe('created');
    const again = await hook(order('E-1')).expect(200);
    expect(again.body).toEqual({ status: 'duplicate', orderId: first.body.orderId });
    ids.order = first.body.orderId;
    const o = await db.order.findUniqueOrThrow({ where: { id: ids.order } });
    expect(o).toMatchObject({
      source: 'yemeksepeti',
      status: 'pending_acceptance',
      totalMinor: 60000, // our menu price
      externalTotalMinor: 58000, // what the platform charged
      externalOrderId: 'E-1',
    });
    const board = await request(server)
      .get(`${API}/delivery/board`)
      .set(as('a.waiter'))
      .expect(200);
    expect(board.body.orders.map((x: { id: string }) => x.id)).toContain(ids.order);
  });

  it('accept → kitchen → handoff records the platform prepayment and completes', async () => {
    const acc = await request(server)
      .post(`${API}/delivery/orders/${ids.order}/accept`)
      .set(as('a.owner'))
      .expect(200);
    expect(acc.body.pendingSync).toEqual([{ action: 'accept', status: 'waiting_adapter' }]);
    await request(server)
      .post(`${API}/delivery/orders/${ids.order}/handoff`)
      .set(as('a.owner'))
      .expect(409);
    const ticket = await db.kitchenTicket.findFirstOrThrow({ where: { orderId: ids.order } });
    await request(server)
      .post(`${API}/kitchen/tickets/${ticket.id}/start`)
      .set(as('a.owner'))
      .expect(200);
    await request(server)
      .post(`${API}/kitchen/tickets/${ticket.id}/ready`)
      .set(as('a.owner'))
      .expect(200);
    const done = await request(server)
      .post(`${API}/delivery/orders/${ids.order}/handoff`)
      .set(as('a.owner'))
      .expect(200);
    expect(done.body.status).toBe('completed');
    const pay = await db.payment.findFirstOrThrow({ where: { orderId: ids.order } });
    expect(pay).toMatchObject({
      method: 'online',
      provider: 'yemeksepeti',
      amountMinor: 60000,
      status: 'succeeded',
    });
    const o = await db.order.findUniqueOrThrow({
      where: { id: ids.order },
      include: { check: true },
    });
    expect(o.paymentStatus).toBe('paid');
    expect(o.check!.status).toBe('paid');
  });

  it('reject stops the order; platform cancellation cancels an unaccepted order', async () => {
    const r1 = await hook(order('E-2')).expect(200);
    const rej = await request(server)
      .post(`${API}/delivery/orders/${r1.body.orderId}/reject`)
      .set(as('a.owner'))
      .send({ reason: 'Ürün tükendi' })
      .expect(200);
    expect(rej.body.status).toBe('rejected');

    const r2 = await hook(order('E-3')).expect(200);
    const c = await hook({
      event: 'order.cancelled',
      externalOrderId: 'E-3',
      reason: 'Müşteri iptali',
    }).expect(200);
    expect(c.body).toEqual({ status: 'cancelled', orderId: r2.body.orderId });
    expect((await db.order.findUniqueOrThrow({ where: { id: r2.body.orderId } })).status).toBe(
      'cancelled',
    );
  });

  it('auto-accept routes straight to the kitchen; a disabled channel refuses orders', async () => {
    await request(server)
      .patch(`${API}/delivery/channels/${ids.channel}`)
      .set(as('a.owner'))
      .send({ autoAccept: true, status: 'active' })
      .expect(200);
    const r = await hook(order('E-4')).expect(200);
    expect((await db.order.findUniqueOrThrow({ where: { id: r.body.orderId } })).status).toBe(
      'accepted',
    );
    await request(server)
      .patch(`${API}/delivery/channels/${ids.channel}`)
      .set(as('a.owner'))
      .send({ status: 'disabled' })
      .expect(200);
    await hook(order('E-5')).expect(503);
  });

  it('staff can key in a tablet order; secret rotation; tenant isolation', async () => {
    await request(server)
      .patch(`${API}/delivery/channels/${ids.channel}`)
      .set(as('a.owner'))
      .send({ status: 'active' })
      .expect(200);
    const res = await request(server)
      .post(`${API}/delivery/channels/${ids.channel}/orders`)
      .set(as('a.waiter'))
      .send({ externalOrderId: 'TAB-1', items: [{ productId: ids.burger, quantity: 1 }] })
      .expect(201);
    expect(res.body.orderId).toBeTruthy();
    await request(server)
      .post(`${API}/delivery/channels/${ids.channel}/orders`)
      .set(as('a.waiter'))
      .send({ externalOrderId: 'TAB-1', items: [{ productId: ids.burger, quantity: 1 }] })
      .expect(409);
    const rotated = await request(server)
      .post(`${API}/delivery/channels/${ids.channel}/rotate-secret`)
      .set(as('a.owner'))
      .expect(200);
    expect(rotated.body.webhookSecret).not.toBe(secret);
    await hook(order('E-6')).expect(401); // old secret no longer valid
    // Another tenant (module opened for it) cannot see or touch the channel.
    await db.subscription.updateMany({
      where: { tenantId: b.tenantId },
      data: { featureOverrides: { 'module.integrations': { enabled: true } } },
    });
    app.get(EntitlementsService).invalidate(b.tenantId);
    const other = await request(server)
      .get(`${API}/delivery/channels`)
      .set(as('b.owner'))
      .expect(200);
    expect(other.body).toEqual([]);
    await request(server)
      .get(`${API}/delivery/channels/${ids.channel}/mappings`)
      .set(as('b.owner'))
      .expect(404);
  });
});
