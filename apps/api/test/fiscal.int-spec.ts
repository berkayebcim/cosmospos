import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API, bearer, createTenant, login, type TenantFixture } from './fixtures.js';
import { createTestApp, createTestPrisma } from './helpers.js';

/**
 * Cash registers (ÖKC): device records, the receipt queue and the bridge protocol.
 * The bridge is played by the test itself, the way a local agent next to the register
 * would call the API; no device or maker service is involved.
 */
describe('Cash registers (ÖKC) and the bridge protocol (integration)', () => {
  let app: INestApplication;
  let server: ReturnType<INestApplication['getHttpServer']>;
  const db = createTestPrisma();
  let a: TenantFixture;
  let b: TenantFixture;
  const t: Record<string, string> = {};
  const as = (key: string) => bearer(t[key]!);
  const ids: Record<string, string> = {};
  let branch = '';
  let bridge = '';
  const asBridge = () => ({ Authorization: `Bearer ${bridge}` });

  const device = (over: Record<string, unknown> = {}) => ({
    branchId: branch,
    name: 'Kasa 1',
    brand: 'inpos',
    model: 'M530',
    serialNo: `AB${Math.floor(Math.random() * 1e8)}`,
    connection: 'gmp3',
    departments: { '1000': 1, '2000': 2 },
    ...over,
  });

  /** Orders at a table, serves everything and returns the check id. */
  const servedCheck = async (table: string, items: { productId: string; quantity: number }[]) => {
    const o = (
      await request(server)
        .post(`${API}/branches/${branch}/orders`)
        .set(as('a.owner'))
        .send({ idempotencyKey: randomUUID(), tableId: table, source: 'waiter', items })
        .expect(201)
    ).body as { id: string };
    for (const tk of await db.kitchenTicket.findMany({
      where: { orderId: o.id },
      select: { id: true },
    })) {
      await request(server)
        .post(`${API}/kitchen/tickets/${tk.id}/ready`)
        .set(as('a.owner'))
        .send({})
        .expect(200);
    }
    const deliveries = await db.serviceDelivery.findMany({
      where: { orderItem: { orderId: o.id } },
      select: { id: true },
    });
    await request(server)
      .post(`${API}/service/deliveries/actions`)
      .set(as('a.owner'))
      .send({ action: 'serve', ids: deliveries.map((d) => d.id) })
      .expect(200);
    return (await db.order.findUniqueOrThrow({ where: { id: o.id }, select: { checkId: true } }))
      .checkId!;
  };
  const pay = (checkId: string, method: string, amountMinor: number) =>
    request(server)
      .post(`${API}/checks/${checkId}/payments`)
      .set(as('a.cashier'))
      .send({ idempotencyKey: randomUUID(), method, amountMinor })
      .expect(200);

  beforeAll(async () => {
    app = await createTestApp();
    server = app.getHttpServer();
    a = await createTenant(db, {
      plan: 'pro',
      branches: 2,
      users: { owner: { role: 'owner' }, cashier: { role: 'cashier', branch: 0 } },
    });
    b = await createTenant(db, { plan: 'pro', branches: 1, users: { owner: { role: 'owner' } } });
    for (const [key, user] of Object.entries(a.users))
      t[`a.${key}`] = (await login(app, user.email)).accessToken;
    t['b.owner'] = (await login(app, b.users.owner!.email)).accessToken;
    branch = a.branches[0]!.id;

    const tenantId = a.tenantId;
    const cat = await db.category.create({ data: { tenantId, name: 'Ana' } });
    const mk = async (name: string, slug: string, price: number, rate: number) =>
      (
        await db.product.create({
          data: {
            tenantId,
            categoryId: cat.id,
            name,
            slug,
            basePriceMinor: price,
            taxRateBps: rate,
            stationType: 'hot',
          },
        })
      ).id;
    ids.burger = await mk('Burger', 'burger', 30000, 1000);
    ids.beer = await mk('Bira', 'bira', 12000, 2000);
    ids.wine = await mk('Şarap', 'sarap', 50000, 2000);
    ids.water = await mk('Su', 'su', 1000, 100);
    for (const n of [1, 2, 3]) {
      ids[`table${n}`] = (
        await request(server)
          .post(`${API}/branches/${branch}/tables`)
          .set(as('a.owner'))
          .send({ number: n, capacity: 4, areaId: null, posX: n * 2, posY: 0, width: 2, height: 2 })
          .expect(201)
      ).body.id;
    }
  });

  afterAll(async () => {
    await app?.close();
    await db.$disconnect();
  });

  it('registers devices; brands are listed as not ready until tested on a real device', async () => {
    const res = await request(server)
      .post(`${API}/fiscal-devices`)
      .set(as('a.owner'))
      .send(device({ serialNo: ' jh20123456 ' }))
      .expect(201);
    ids.device = res.body.id;
    expect(res.body).toMatchObject({
      serialNo: 'JH20123456',
      brand: 'inpos',
      bridge: { paired: false, online: false },
    });

    const settings = await request(server)
      .get(`${API}/fiscal-devices`)
      .set(as('a.owner'))
      .expect(200);
    expect(settings.body.brands.map((x: { key: string }) => x.key)).toEqual([
      'inpos',
      'hugin',
      'beko',
      'paygo',
      'ingenico',
      'pavo',
      'pax',
    ]);
    expect(settings.body.brands.every((x: { ready: boolean }) => !x.ready)).toBe(true);
    expect(settings.body.devices).toHaveLength(1);

    // Same registry number twice, bad input, wrong roles, other tenant.
    await request(server)
      .post(`${API}/fiscal-devices`)
      .set(as('a.owner'))
      .send(device({ serialNo: 'JH20123456' }))
      .expect(409);
    await request(server)
      .post(`${API}/fiscal-devices`)
      .set(as('a.owner'))
      .send(device({ serialNo: 'ab-12' }))
      .expect(400);
    await request(server)
      .post(`${API}/fiscal-devices`)
      .set(as('a.owner'))
      .send(device({ departments: { '1000': 1, '2000': 1 } }))
      .expect(400);
    await request(server)
      .post(`${API}/fiscal-devices`)
      .set(as('a.owner'))
      .send(device({ brand: 'unknown' }))
      .expect(400);
    await request(server).get(`${API}/fiscal-devices`).set(as('a.cashier')).expect(403);
    await request(server)
      .post(`${API}/fiscal-devices`)
      .set(as('b.owner'))
      .send(device())
      .expect(404);
    await request(server)
      .put(`${API}/fiscal-devices/${ids.device}`)
      .set(as('b.owner'))
      .send(device({ branchId: b.branches[0]!.id }))
      .expect(404);
  });

  it('only prints through a bridge that reported in', async () => {
    ids.check1 = await servedCheck(ids.table1!, [
      { productId: ids.burger!, quantity: 2 },
      { productId: ids.beer!, quantity: 2 },
    ]);
    await pay(ids.check1, 'cash', 40000);

    // No paired device yet: nothing offered at the till.
    let view = await request(server)
      .get(`${API}/checks/${ids.check1}/fiscal`)
      .set(as('a.cashier'))
      .expect(200);
    expect(view.body).toEqual({ devices: [], receipts: [] });

    // Bridge tokens: shown once, stored hashed, wrong or missing tokens rejected.
    const issued = await request(server)
      .post(`${API}/fiscal-devices/${ids.device}/bridge-token`)
      .set(as('a.owner'))
      .expect(201);
    bridge = issued.body.token;
    expect(bridge).toMatch(/^okc_[A-Za-z0-9_-]{43}$/);
    const stored = await db.fiscalDevice.findUniqueOrThrow({ where: { id: ids.device! } });
    expect(stored.bridgeTokenHash).not.toContain(bridge);
    expect(stored.bridgeTokenHint).toBe(bridge.slice(-4));

    view = await request(server)
      .get(`${API}/checks/${ids.check1}/fiscal`)
      .set(as('a.cashier'))
      .expect(200);
    expect(view.body.devices).toEqual([
      { id: ids.device, name: 'Kasa 1', online: false, ready: false },
    ]);
    await request(server)
      .post(`${API}/checks/${ids.check1}/fiscal`)
      .set(as('a.cashier'))
      .send({ deviceId: ids.device })
      .expect(422);

    await request(server)
      .post(`${API}/fiscal-bridge/heartbeat`)
      .send({ version: '1.0.0' })
      .expect(401);
    await request(server)
      .post(`${API}/fiscal-bridge/heartbeat`)
      .set({ Authorization: `Bearer okc_${'x'.repeat(43)}` })
      .send({ version: '1.0.0' })
      .expect(401);
    const hb = await request(server)
      .post(`${API}/fiscal-bridge/heartbeat`)
      .set(asBridge())
      .send({ version: 'test-bridge 1.0.0' })
      .expect(200);
    expect(hb.body).toEqual({
      deviceId: ids.device,
      serialNo: 'JH20123456',
      isActive: true,
      queued: 0,
    });

    // Online now, but the check is only partly paid.
    const partly = await request(server)
      .post(`${API}/checks/${ids.check1}/fiscal`)
      .set(as('a.cashier'))
      .send({ deviceId: ids.device })
      .expect(422);
    expect(partly.body.message).toMatch(/tamamı ödenmiş/);
  });

  it('queues a paid check once, hands it to the bridge and records the outcome', async () => {
    await pay(ids.check1!, 'card_manual', 44000);
    const sent = await request(server)
      .post(`${API}/checks/${ids.check1}/fiscal`)
      .set(as('a.cashier'))
      .send({ deviceId: ids.device })
      .expect(201);
    expect(sent.body.receipts).toMatchObject([{ status: 'queued', totalMinor: 84000 }]);
    const again = await request(server)
      .post(`${API}/checks/${ids.check1}/fiscal`)
      .set(as('a.cashier'))
      .send({ deviceId: ids.device })
      .expect(409);
    expect(again.body.message).toMatch(/bekleyen/);

    const job = await request(server)
      .post(`${API}/fiscal-bridge/jobs/claim`)
      .set(asBridge())
      .expect(200);
    ids.receipt1 = job.body.id;
    expect(job.body).toEqual({
      id: ids.receipt1,
      device: { serialNo: 'JH20123456', brand: 'inpos', model: 'M530', connection: 'gmp3' },
      basket: {
        version: 1,
        currency: 'TRY',
        checkNumber: expect.any(Number),
        lines: [
          {
            name: 'Burger',
            quantity: 2,
            unitPriceMinor: 30000,
            amountMinor: 60000,
            taxRateBps: 1000,
            department: 1,
          },
          {
            name: 'Bira',
            quantity: 2,
            unitPriceMinor: 12000,
            amountMinor: 24000,
            taxRateBps: 2000,
            department: 2,
          },
        ],
        discountMinor: 0,
        totalMinor: 84000,
        payments: [
          { type: 'cash', amountMinor: 40000 },
          { type: 'card', amountMinor: 44000 },
        ],
      },
    });
    // One receipt at a time per register.
    await request(server).post(`${API}/fiscal-bridge/jobs/claim`).set(asBridge()).expect(204);

    await request(server)
      .post(`${API}/fiscal-bridge/jobs/${ids.receipt1}/result`)
      .set(asBridge())
      .send({ status: 'printed', fiscalNo: '0042', zNo: '17' })
      .expect(200);
    // The bridge may repeat itself; a different answer is refused.
    await request(server)
      .post(`${API}/fiscal-bridge/jobs/${ids.receipt1}/result`)
      .set(asBridge())
      .send({ status: 'printed', fiscalNo: '0042', zNo: '17' })
      .expect(200);
    await request(server)
      .post(`${API}/fiscal-bridge/jobs/${ids.receipt1}/result`)
      .set(asBridge())
      .send({ status: 'failed', error: 'Kağıt bitti' })
      .expect(409);

    const view = await request(server)
      .get(`${API}/checks/${ids.check1}/fiscal`)
      .set(as('a.cashier'))
      .expect(200);
    expect(view.body.receipts).toMatchObject([
      { status: 'printed', fiscalNo: '0042', zNo: '17', attempts: 1 },
    ]);
    const printedAgain = await request(server)
      .post(`${API}/checks/${ids.check1}/fiscal`)
      .set(as('a.cashier'))
      .send({ deviceId: ids.device })
      .expect(409);
    expect(printedAgain.body.message).toMatch(/zaten basıldı/);

    await expect(db.fiscalReceipt.delete({ where: { id: ids.receipt1! } })).rejects.toThrow();
  });

  it('refuses a check the register would add up differently', async () => {
    ids.check2 = await servedCheck(ids.table2!, [{ productId: ids.water!, quantity: 1 }]);
    await pay(ids.check2, 'cash', 1000);
    const res = await request(server)
      .post(`${API}/checks/${ids.check2}/fiscal`)
      .set(as('a.cashier'))
      .send({ deviceId: ids.device })
      .expect(422);
    expect(res.body.message).toMatch(/%1 KDV için departman/);
    expect(await db.fiscalReceipt.count({ where: { checkId: ids.check2 } })).toBe(0);
  });

  it('never resends a receipt whose outcome is unknown until a cashier settles it', async () => {
    ids.check3 = await servedCheck(ids.table3!, [{ productId: ids.wine!, quantity: 1 }]);
    await pay(ids.check3, 'card_manual', 50000);
    await request(server)
      .post(`${API}/checks/${ids.check3}/fiscal`)
      .set(as('a.cashier'))
      .send({ deviceId: ids.device })
      .expect(201);
    const job = await request(server)
      .post(`${API}/fiscal-bridge/jobs/claim`)
      .set(asBridge())
      .expect(200);
    ids.receipt3 = job.body.id;
    // The bridge went silent after taking it.
    await db.fiscalReceipt.update({
      where: { id: ids.receipt3! },
      data: { claimedAt: new Date(Date.now() - 6 * 60_000) },
    });
    const view = await request(server)
      .get(`${API}/checks/${ids.check3}/fiscal`)
      .set(as('a.cashier'))
      .expect(200);
    expect(view.body.receipts).toMatchObject([{ status: 'unknown' }]);
    await request(server).post(`${API}/fiscal-bridge/jobs/claim`).set(asBridge()).expect(204);
    await request(server)
      .post(`${API}/checks/${ids.check3}/fiscal`)
      .set(as('a.cashier'))
      .send({ deviceId: ids.device })
      .expect(409);

    // Settling it takes a refund-level permission.
    await request(server)
      .post(`${API}/fiscal-receipts/${ids.receipt3}/resolve`)
      .set(as('a.cashier'))
      .send({ outcome: 'failed' })
      .expect(403);
    await request(server)
      .post(`${API}/fiscal-receipts/${ids.receipt3}/resolve`)
      .set(as('b.owner'))
      .send({ outcome: 'failed' })
      .expect(404);
    const settled = await request(server)
      .post(`${API}/fiscal-receipts/${ids.receipt3}/resolve`)
      .set(as('a.owner'))
      .send({ outcome: 'failed' })
      .expect(200);
    expect(settled.body.receipts).toMatchObject([{ status: 'failed' }]);
    await request(server)
      .post(`${API}/fiscal-receipts/${ids.receipt3}/resolve`)
      .set(as('a.owner'))
      .send({ outcome: 'printed', fiscalNo: '1' })
      .expect(409);
    // A late answer from the bridge cannot overwrite what the cashier decided.
    await request(server)
      .post(`${API}/fiscal-bridge/jobs/${ids.receipt3}/result`)
      .set(asBridge())
      .send({ status: 'printed', fiscalNo: '0043' })
      .expect(409);

    // After a failure the check may be sent again.
    await request(server)
      .post(`${API}/checks/${ids.check3}/fiscal`)
      .set(as('a.cashier'))
      .send({ deviceId: ids.device })
      .expect(201);
    const retry = await request(server)
      .post(`${API}/fiscal-bridge/jobs/claim`)
      .set(asBridge())
      .expect(200);
    await request(server)
      .post(`${API}/fiscal-bridge/jobs/${retry.body.id}/result`)
      .set(asBridge())
      .send({ status: 'failed', error: 'Kağıt bitti' })
      .expect(200);
    const after = await request(server)
      .get(`${API}/checks/${ids.check3}/fiscal`)
      .set(as('a.cashier'))
      .expect(200);
    expect(after.body.receipts.map((r: { status: string }) => r.status)).toEqual([
      'failed',
      'failed',
    ]);
    expect(after.body.receipts[1].errorMessage).toBe('Kağıt bitti');
  });

  it('keeps tenants apart and stops a revoked bridge', async () => {
    await request(server).get(`${API}/checks/${ids.check1}/fiscal`).set(as('b.owner')).expect(404);
    await request(server)
      .post(`${API}/fiscal-devices/${ids.device}/bridge-token`)
      .set(as('b.owner'))
      .expect(404);

    const revoked = await request(server)
      .post(`${API}/fiscal-devices/${ids.device}/bridge-revoke`)
      .set(as('a.owner'))
      .expect(200);
    expect(revoked.body.bridge).toMatchObject({ paired: false, online: false });
    await request(server)
      .post(`${API}/fiscal-bridge/heartbeat`)
      .set(asBridge())
      .send({ version: '1.0.0' })
      .expect(401);
    await request(server).post(`${API}/fiscal-bridge/jobs/claim`).set(asBridge()).expect(401);
  });
});
