import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DeliverySyncService } from '../src/delivery/delivery-sync.service.js';
import { DELIVERY_ENDPOINTS } from '../src/delivery/platform-http.js';
import { API, bearer, createTenant, login, type TenantFixture } from './fixtures.js';
import { createTestApp, createTestPrisma } from './helpers.js';

/**
 * Trendyol, Getir and Yemeksepeti adapters against a local stand-in that follows the
 * platforms' public documentation. Nothing leaves this machine.
 */
interface Call {
  method: string;
  path: string;
  headers: Record<string, unknown>;
  body: Record<string, unknown>;
}

describe('Delivery platform APIs (integration)', () => {
  let app: INestApplication;
  let server: ReturnType<INestApplication['getHttpServer']>;
  let sync: DeliverySyncService;
  let fake: Server;
  let base = '';
  const original = { ...DELIVERY_ENDPOINTS };
  const db = createTestPrisma();
  let a: TenantFixture;
  let calls: Call[] = [];
  let answers: Record<string, { status?: number; body?: unknown }> = {};
  const t: Record<string, string> = {};
  const as = (key: string) => bearer(t[key]!);
  const channel: Record<string, string> = {};
  let branch = '';
  let burger = '';

  const made = (path: string) => calls.filter((c) => c.path.startsWith(path));

  /** Runs queued status updates now, ignoring the retry delay. */
  const flush = async () => {
    await db.deliveryOutbox.updateMany({
      where: { tenantId: a.tenantId, status: 'pending' },
      data: { nextAttemptAt: new Date(0) },
    });
    await sync.flush(a.tenantId);
  };

  const connect = async (
    provider: string,
    externalStoreId: string,
    credentials: object,
    code: string,
  ) => {
    const res = await request(server)
      .post(`${API}/delivery/channels`)
      .set(as('owner'))
      .send({ branchId: branch, provider, externalStoreId, credentials })
      .expect(201);
    channel[provider] = res.body.channel.id;
    await request(server)
      .put(`${API}/delivery/channels/${channel[provider]}/mappings`)
      .set(as('owner'))
      .send({ rows: [{ externalCode: code, productId: burger }] })
      .expect(200);
    const test = await request(server)
      .post(`${API}/delivery/channels/${channel[provider]}/test`)
      .set(as('owner'))
      .expect(200);
    expect(test.body).toMatchObject({ ok: true });
  };

  const orderOf = (provider: string, externalOrderId: string) =>
    db.order.findFirst({ where: { channelId: channel[provider], externalOrderId } });

  const act = (orderId: string, path: string, body?: object) =>
    request(server).post(`${API}/delivery/orders/${orderId}/${path}`).set(as('owner')).send(body);

  const cook = async (orderId: string) => {
    for (const ticket of await db.kitchenTicket.findMany({ where: { orderId } })) {
      for (const step of ['start', 'ready']) {
        await request(server)
          .post(`${API}/kitchen/tickets/${ticket.id}/${step}`)
          .set(as('owner'))
          .expect(200);
      }
    }
  };

  beforeAll(async () => {
    fake = createServer((req, res) => {
      let raw = '';
      req.on('data', (c: Buffer) => (raw += c.toString()));
      req.on('end', () => {
        const path = req.url!.split('?')[0]!;
        const json = req.headers['content-type']?.includes('json');
        calls.push({
          method: req.method!,
          path,
          headers: { ...req.headers, query: req.url!.split('?')[1] ?? '' },
          body: (raw && json
            ? JSON.parse(raw)
            : Object.fromEntries(new URLSearchParams(raw))) as Call['body'],
        });
        const ans = answers[path] ?? { body: {} };
        res.writeHead(ans.status ?? 200, { 'content-type': 'application/json' });
        res.end(ans.body === undefined ? '' : JSON.stringify(ans.body));
      });
    });
    await new Promise<void>((ok) => fake.listen(0, '127.0.0.1', ok));
    base = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
    DELIVERY_ENDPOINTS.trendyol = base;
    DELIVERY_ENDPOINTS.getir = base;
    DELIVERY_ENDPOINTS.yemeksepetiUrl = new RegExp(`^${base}$`);

    app = await createTestApp();
    server = app.getHttpServer();
    sync = app.get(DeliverySyncService);
    a = await createTenant(db, {
      plan: 'pro',
      branches: 1,
      users: { owner: { role: 'owner' }, waiter: { role: 'waiter', branch: 0 } },
    });
    for (const [key, user] of Object.entries(a.users))
      t[key] = (await login(app, user.email)).accessToken;
    branch = a.branches[0]!.id;
    const cat = await db.category.create({ data: { tenantId: a.tenantId, name: 'Ana' } });
    burger = (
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

  beforeEach(() => {
    calls = [];
    answers = {
      '/auth/login': { body: { token: 'getir-token', restaurantId: 'GR-1' } },
      '/food-orders/active': { body: [] },
      '/food-orders/periodic/cancelled': { body: [] },
      '/v2/login': { body: { access_token: 'ys-token', expires_in: 600 } },
    };
  });

  afterAll(async () => {
    Object.assign(DELIVERY_ENDPOINTS, original);
    await app.close();
    await db.$disconnect();
    fake.close();
  });

  // --- Trendyol ----------------------------------------------------------------------------

  const PACKAGES = '/integrator/order/meal/suppliers/900/packages';
  const pkg = (id: string, extra: object = {}) => ({
    id,
    storeId: 153,
    orderCode: '1E1',
    packageStatus: 'Created',
    storePickupSelected: false,
    deliveryType: 'STORE',
    totalPrice: 602.7,
    customer: { firstName: 'Test', lastName: 'K' },
    address: { address1: 'Örnek Sk.', doorNumber: '4', city: 'İstanbul' },
    payment: { paymentType: 'PAY_WITH_ON_DELIVERY', onDelivery: { paymentType: 'CASH' } },
    customerNote: 'Zili çalmayın',
    lines: [
      {
        productId: 5001,
        name: 'Menü',
        items: [
          { packageItemId: 'i1', isCancelled: false },
          { packageItemId: 'i2', isCancelled: false },
        ],
        modifierProducts: [{ name: 'Patates', modifierProducts: [{ name: 'Ketçap' }] }],
        removedIngredients: [{ name: 'Soğan' }],
      },
    ],
    ...extra,
  });

  it('needs every key the platform issues, and never returns them', async () => {
    const res = await request(server)
      .post(`${API}/delivery/channels`)
      .set(as('owner'))
      .send({
        branchId: branch,
        provider: 'trendyol',
        externalStoreId: '153',
        credentials: { apiKey: 'k' },
      })
      .expect(400);
    expect(JSON.stringify(res.body)).toContain('credentials.apiSecret');
  });

  it('refuses wrong keys in the connection test and keeps the channel closed to polling', async () => {
    answers['/integrator/store/meal/suppliers/900/stores'] = { status: 401, body: {} };
    const res = await request(server)
      .post(`${API}/delivery/channels`)
      .set(as('owner'))
      .send({
        branchId: branch,
        provider: 'trendyol',
        externalStoreId: '153',
        credentials: {
          supplierId: '900',
          apiKey: 'test-key',
          apiSecret: 'test-secret',
          executorUser: 'kasa@example.test',
        },
      })
      .expect(201);
    expect(JSON.stringify(res.body)).not.toContain('test-secret');
    channel.trendyol = res.body.channel.id;
    const test = await request(server)
      .post(`${API}/delivery/channels/${channel.trendyol}/test`)
      .set(as('owner'))
      .expect(200);
    expect(test.body).toMatchObject({ ok: false });
    calls = [];
    await sync.poll(a.tenantId);
    expect(calls).toEqual([]);
    await request(server)
      .post(`${API}/delivery/channels/${channel.trendyol}/test`)
      .set(as('waiter'))
      .expect(403);
  });

  it('Trendyol: tests, polls, tells about unmapped products once, takes the order once', async () => {
    const test = await request(server)
      .post(`${API}/delivery/channels/${channel.trendyol}/test`)
      .set(as('owner'))
      .expect(200);
    expect(test.body).toMatchObject({ ok: true });
    expect(calls[0]!.headers.authorization).toBe(
      `Basic ${Buffer.from('test-key:test-secret').toString('base64')}`,
    );
    expect(calls[0]!.headers['x-executor-user']).toBe('kasa@example.test');

    answers[PACKAGES] = { body: { totalPages: 1, content: [pkg('T-1')] } };
    await sync.poll(a.tenantId);
    await sync.poll(a.tenantId);
    expect(await orderOf('trendyol', 'T-1')).toBeNull();
    expect(
      await db.notification.count({
        where: { tenantId: a.tenantId, title: { contains: 'T-1' } },
      }),
    ).toBe(1);

    await request(server)
      .put(`${API}/delivery/channels/${channel.trendyol}/mappings`)
      .set(as('owner'))
      .send({ rows: [{ externalCode: '5001', productId: burger }] })
      .expect(200);
    await sync.poll(a.tenantId);
    await sync.poll(a.tenantId);
    expect(await db.order.count({ where: { channelId: channel.trendyol } })).toBe(1);
    const o = (await orderOf('trendyol', 'T-1'))!;
    expect(o).toMatchObject({ status: 'pending_acceptance', externalTotalMinor: 60270 });
    const item = await db.orderItem.findFirstOrThrow({ where: { orderId: o.id } });
    expect(item.quantity).toBe(2);
    expect(item.note).toBe('Patates, Ketçap; çıkar: Soğan');

    const board = await request(server).get(`${API}/delivery/board`).set(as('waiter')).expect(200);
    const card = board.body.orders.find((x: { id: string }) => x.id === o.id);
    expect(card).toMatchObject({
      connected: true,
      delivery: { displayCode: '1E1', paymentType: 'cash', courier: 'restaurant' },
    });
    expect(JSON.stringify(card)).not.toContain('itemIds');
  });

  it('Trendyol: accept → ready → courier → delivered reach the platform in order; cash at the door', async () => {
    const o = (await orderOf('trendyol', 'T-1'))!;
    await act(o.id, 'accept').expect(200);
    await cook(o.id);
    // First try fails for a moment: nothing overtakes the waiting "accept".
    answers[`${PACKAGES}/picked`] = { status: 503, body: {} };
    await flush();
    expect(calls.filter((c) => c.method === 'PUT').map((c) => c.path)).toEqual([
      `${PACKAGES}/picked`,
    ]);
    delete answers[`${PACKAGES}/picked`];
    calls = [];
    await flush();
    await flush();
    expect(calls.map((c) => c.path)).toEqual([`${PACKAGES}/picked`, `${PACKAGES}/invoiced`]);
    expect(calls[0]!.body).toEqual({ packageId: 'T-1', preparationTime: 30 });

    await act(o.id, 'handoff').expect(200);
    const pay = await db.payment.findFirstOrThrow({ where: { orderId: o.id } });
    expect(pay).toMatchObject({ method: 'cash', provider: 'trendyol' });
    calls = [];
    await flush();
    const board = await act(o.id, 'delivered').expect(200);
    expect(board.body.canMarkDelivered).toBe(false);
    await act(o.id, 'delivered').expect(409);
    await flush();
    expect(calls.map((c) => c.path)).toEqual([
      `${PACKAGES}/T-1/manual-shipped`,
      `${PACKAGES}/T-1/manual-delivered`,
    ]);
    calls = [];
    await flush();
    expect(calls).toEqual([]);
  });

  it('Trendyol: rejection sends the chosen reason; a refused update is not repeated', async () => {
    answers[PACKAGES] = { body: { content: [pkg('T-2')] } };
    await sync.poll(a.tenantId);
    const o = (await orderOf('trendyol', 'T-2'))!;
    const options = await request(server)
      .get(`${API}/delivery/orders/${o.id}/reject-options`)
      .set(as('owner'))
      .expect(200);
    expect(options.body.map((x: { id: string }) => x.id)).toContain('621');
    await act(o.id, 'reject', { reason: 'Ürün tükendi', reasonId: '621' }).expect(200);
    answers[`${PACKAGES}/unsupplied`] = { status: 400, body: { message: 'gecersiz' } };
    calls = [];
    await flush();
    await flush();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body).toEqual({ packageId: 'T-2', itemIdList: ['i1', 'i2'], reasonId: 621 });
    const row = await db.deliveryOutbox.findFirstOrThrow({ where: { orderId: o.id } });
    expect(row.status).toBe('failed');
    expect(
      await db.notification.count({
        where: { tenantId: a.tenantId, title: { contains: 'bildirilemedi' } },
      }),
    ).toBe(1);
  });

  it('Trendyol: a cancellation on the platform cancels the order here', async () => {
    answers[PACKAGES] = { body: { content: [pkg('T-3')] } };
    await sync.poll(a.tenantId);
    answers[PACKAGES] = {
      body: {
        content: [
          pkg('T-3', { packageStatus: 'Cancelled' }),
          pkg('T-9', { storeId: 999 }), // another store of the same supplier
        ],
      },
    };
    await sync.poll(a.tenantId);
    expect((await orderOf('trendyol', 'T-3'))!.status).toBe('cancelled');
    expect(await orderOf('trendyol', 'T-9')).toBeNull();
  });

  // --- Getir -------------------------------------------------------------------------------

  it('Getir: polls, accepts, hands over to the platform courier', async () => {
    await connect('getir', 'GR-1', { appSecretKey: 'app', restaurantSecretKey: 'rest' }, 'gp-1');
    const order = (id: string, extra: object = {}) => ({
      id,
      confirmationId: 'a12',
      isScheduled: false,
      client: { name: 'Test K.', deliveryAddress: { address: 'Örnek Cd.', city: 'İstanbul' } },
      products: [
        {
          id: 'line-1',
          product: 'gp-1',
          count: 1,
          displayInfo: { options: { tr: ['Acılı'] } },
          note: 'Az pişsin',
        },
      ],
      totalPrice: 320,
      totalDiscountedPrice: 300.5,
      deliveryType: 1,
      paymentMethodText: { tr: 'Online Kart' },
      ...extra,
    });
    answers['/food-orders/active'] = {
      body: [order('G-1'), order('G-2', { verifyDate: '2026-12-10T10:00:00Z' })],
    };
    await sync.poll(a.tenantId);
    expect(await orderOf('getir', 'G-2')).toBeNull(); // accepted on Getir's own screen
    const o = (await orderOf('getir', 'G-1'))!;
    expect(o.externalTotalMinor).toBe(30050);
    const item = await db.orderItem.findFirstOrThrow({ where: { orderId: o.id } });
    expect(item.note).toBe('Acılı; Az pişsin');
    await act(o.id, 'accept').expect(200);
    await cook(o.id);
    await act(o.id, 'handoff').expect(200);
    calls = [];
    for (let i = 0; i < 3; i++) await flush();
    expect(calls.map((c) => c.path)).toEqual([
      '/food-orders/G-1/verify',
      '/food-orders/G-1/prepare',
      '/food-orders/G-1/handover',
    ]);
    expect(calls[0]!.headers.token).toBe('getir-token');
    const pay = await db.payment.findFirstOrThrow({ where: { orderId: o.id } });
    expect(pay.method).toBe('online');
  });

  it('Getir: signs in again when the token has expired', async () => {
    answers['/food-orders/active'] = { status: 401, body: {} };
    await sync.poll(a.tenantId);
    expect(made('/auth/login')).toHaveLength(1);
    const row = await db.deliveryChannel.findUniqueOrThrow({ where: { id: channel.getir } });
    expect(row.lastError).toContain('anahtarlar kabul edilmedi');
  });

  // --- Yemeksepeti ---------------------------------------------------------------------------

  const SECRET = 'plugin-shared-secret';
  const jwt = (secret = SECRET, header: object = { alg: 'HS512' }, claims: object = {}) => {
    const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const head = `${part(header)}.${part({ service: 'middleware', ...claims })}`;
    return `Bearer ${head}.${createHmac('sha512', secret).update(head).digest('base64url')}`;
  };
  const ysOrder = (token: string) => ({
    token,
    code: 'n0s1',
    shortCode: '42',
    comments: { customerComment: 'Acele' },
    customer: { firstName: 'Test', lastName: 'K', mobilePhone: '' },
    delivery: { address: null, riderPickupTime: '2026-12-10T10:00:00Z' },
    expeditionType: 'delivery',
    payment: { status: 'paid', type: 'online' },
    price: { grandTotal: '250.00' },
    products: [
      {
        id: 'x',
        remoteCode: 'ys-1',
        name: 'Burger',
        quantity: '1',
        selectedToppings: [{ name: 'Peynir', quantity: 2, children: [] }],
      },
    ],
    test: false,
  });
  const plugin = (path: string) => `${API}/webhooks/yemeksepeti/${channel.yemeksepeti}/${path}`;

  it('Yemeksepeti: refuses a middleware address outside the allowed hosts', async () => {
    const res = await request(server)
      .post(`${API}/delivery/channels`)
      .set(as('owner'))
      .send({
        branchId: branch,
        provider: 'yemeksepeti',
        externalStoreId: 'YS-R1',
        credentials: {
          username: 'u',
          password: 'p',
          middlewareUrl: 'http://169.254.169.254',
          pluginSecret: SECRET,
        },
      })
      .expect(201);
    channel.yemeksepeti = res.body.channel.id;
    expect(res.body.channel.pluginPath).toContain(channel.yemeksepeti);
    const test = await request(server)
      .post(`${API}/delivery/channels/${channel.yemeksepeti}/test`)
      .set(as('owner'))
      .expect(200);
    expect(test.body.ok).toBe(false);
    expect(calls).toEqual([]);
    await request(server)
      .patch(`${API}/delivery/channels/${channel.yemeksepeti}`)
      .set(as('owner'))
      .send({
        credentials: { username: 'u', password: 'p', middlewareUrl: base, pluginSecret: SECRET },
      })
      .expect(200);
    await request(server)
      .post(`${API}/delivery/channels/${channel.yemeksepeti}/test`)
      .set(as('owner'))
      .expect(200);
    await request(server)
      .put(`${API}/delivery/channels/${channel.yemeksepeti}/mappings`)
      .set(as('owner'))
      .send({ rows: [{ externalCode: 'ys-1', productId: burger }] })
      .expect(200);
  });

  it('Yemeksepeti: only correctly signed calls get in', async () => {
    const send = (auth?: string, path = 'order/YS-R1') => {
      const r = request(server).post(plugin(path));
      return (auth ? r.set('authorization', auth) : r).send(ysOrder('tok-x'));
    };
    await send().expect(401);
    await send(jwt('wrong-secret')).expect(401);
    await send(jwt(SECRET, { alg: 'none' })).expect(401);
    await send(jwt(SECRET, { alg: 'HS512' }, { exp: 1000 })).expect(401);
    await send(jwt(SECRET, { alg: 'HS512' }, { service: 'other' })).expect(401);
    await send(jwt(), 'order/OTHER').expect(401);
    expect(await db.order.count({ where: { channelId: channel.yemeksepeti } })).toBe(0);
  });

  it('Yemeksepeti: takes an order once, reports statuses, honours cancellations', async () => {
    const send = (token: string) =>
      request(server)
        .post(plugin('order/YS-R1'))
        .set('authorization', jwt())
        .send(ysOrder(token))
        .expect(200);
    const r = await send('tok-1');
    const id = r.body.remoteResponse.remoteOrderId as string;
    expect((await send('tok-1')).body.remoteResponse.remoteOrderId).toBe(id);
    await act(id, 'accept').expect(200);
    await cook(id);
    for (let i = 0; i < 2; i++) await flush();
    const [first] = made('/v2/order/status/tok-1');
    expect(first!.body).toMatchObject({ status: 'order_accepted', remoteOrderId: id });
    expect(first!.headers.authorization).toBe('Bearer ys-token');
    expect(made('/v2/orders/tok-1/preparation-completed')).toHaveLength(1);

    const second = (await send('tok-2')).body.remoteResponse.remoteOrderId as string;
    await request(server)
      .put(plugin(`remoteId/YS-R1/remoteOrder/${second}/posOrderStatus`))
      .set('authorization', jwt())
      .send({ status: 'ORDER_CANCELLED', message: 'Müşteri vazgeçti' })
      .expect(200);
    expect((await db.order.findUniqueOrThrow({ where: { id: second } })).status).toBe('cancelled');

    const unknown = ysOrder('tok-3');
    unknown.products[0]!.remoteCode = 'yok';
    const bad = await request(server)
      .post(plugin('order/YS-R1'))
      .set('authorization', jwt())
      .send(unknown)
      .expect(400);
    expect(JSON.stringify(bad.body)).toContain('yok');
  });
});
