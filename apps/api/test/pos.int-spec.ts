import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API, bearer, createTenant, login, type TenantFixture } from './fixtures.js';
import { createTestApp, createTestPrisma } from './helpers.js';

interface Detail {
  id: string;
  status: string;
  totalMinor: number;
  paidMinor: number;
  remainingMinor: number;
  subtotalMinor: number;
  discountMinor: number;
  taxMinor: number;
  taxes: { rateBps: number; baseMinor: number; taxMinor: number }[];
  lines: { id: string; name: string; amountMinor: number; isVoided: boolean }[];
  adjustments: {
    id: string;
    type: string;
    reversesId: string | null;
    amountMinor: number;
    reason: string;
  }[];
  payments: {
    id: string;
    method: string;
    amountMinor: number;
    changeMinor: number | null;
    refundedMinor: number;
    status: string;
  }[];
}

describe('Phase 9 cash desk: payments, discounts, voids, refunds, day end (integration)', () => {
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

  const order = async (tableId: string, items: { productId: string; quantity: number }[]) =>
    (
      await request(server)
        .post(`${API}/branches/${branch}/orders`)
        .set(as('a.owner'))
        .send({ idempotencyKey: randomUUID(), tableId, source: 'waiter', items })
        .expect(201)
    ).body as { id: string };
  const cookAndServe = async (orderId: string) => {
    for (const tk of await db.kitchenTicket.findMany({
      where: { orderId },
      select: { id: true },
    })) {
      await request(server)
        .post(`${API}/kitchen/tickets/${tk.id}/ready`)
        .set(as('a.owner'))
        .send({})
        .expect(200);
    }
    const deliveries = await db.serviceDelivery.findMany({
      where: { orderItem: { orderId } },
      select: { id: true },
    });
    await request(server)
      .post(`${API}/service/deliveries/actions`)
      .set(as('a.owner'))
      .send({ action: 'serve', ids: deliveries.map((d) => d.id) })
      .expect(200);
  };
  const checkOf = async (orderId: string) =>
    (await db.order.findUniqueOrThrow({ where: { id: orderId }, select: { checkId: true } }))
      .checkId!;
  const pay = (key: string, checkId: string, body: Record<string, unknown>) =>
    request(server)
      .post(`${API}/checks/${checkId}/payments`)
      .set(as(key))
      .send({ idempotencyKey: randomUUID(), ...body });

  beforeAll(async () => {
    app = await createTestApp();
    server = app.getHttpServer();
    a = await createTenant(db, {
      plan: 'pro',
      branches: 2,
      users: {
        owner: { role: 'owner' },
        cashier: { role: 'cashier', branch: 0 },
        cashier2: { role: 'cashier', branch: 1 },
        waiter: { role: 'waiter', branch: 0 },
      },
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
    const mk = async (
      name: string,
      slug: string,
      price: number,
      rate: number,
      stationType: 'hot' | 'beverage',
    ) =>
      (
        await db.product.create({
          data: {
            tenantId,
            categoryId: cat.id,
            name,
            slug,
            basePriceMinor: price,
            taxRateBps: rate,
            stationType,
          },
        })
      ).id;
    ids.burger = await mk('Burger', 'burger', 30000, 1000, 'hot');
    ids.beer = await mk('Bira', 'bira', 12000, 2000, 'beverage');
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

  it('lists open checks and shows lines with KDV per rate', async () => {
    const o = await order(ids.table1!, [
      { productId: ids.burger!, quantity: 2 },
      { productId: ids.beer!, quantity: 2 },
    ]);
    ids.order1 = o.id;
    await cookAndServe(o.id);
    ids.check1 = await checkOf(o.id);

    const list = await request(server)
      .get(`${API}/branches/${branch}/checks`)
      .set(as('a.cashier'))
      .expect(200);
    const row = list.body.items.find((c: { id: string }) => c.id === ids.check1);
    expect(row).toMatchObject({
      totalMinor: 84000,
      paidMinor: 0,
      remainingMinor: 84000,
      inProgress: 0,
      table: { number: 1 },
    });

    const d = (
      await request(server).get(`${API}/checks/${ids.check1}`).set(as('a.cashier')).expect(200)
    ).body as Detail;
    expect(d.lines).toHaveLength(2);
    expect(d.taxes).toEqual([
      { rateBps: 1000, baseMinor: 54545, taxMinor: 5455 },
      { rateBps: 2000, baseMinor: 20000, taxMinor: 4000 },
    ]);
    await request(server).get(`${API}/checks/${ids.check1}`).set(as('a.waiter')).expect(200);
    await request(server).get(`${API}/checks/${ids.check1}`).set(as('a.cashier2')).expect(404);
    await request(server).get(`${API}/checks/${ids.check1}`).set(as('b.owner')).expect(404);
  });

  it('applies, limits and reverses discounts as ledger entries', async () => {
    await request(server)
      .post(`${API}/checks/${ids.check1}/discounts`)
      .set(as('a.cashier'))
      .send({ kind: 'percent', value: 10, reason: 'Müdavim' })
      .expect(403);
    await request(server)
      .post(`${API}/checks/${ids.check1}/discounts`)
      .set(as('a.owner'))
      .send({ kind: 'amount', value: 90000, reason: 'Çok fazla' })
      .expect(409);
    let d = (
      await request(server)
        .post(`${API}/checks/${ids.check1}/discounts`)
        .set(as('a.owner'))
        .send({ kind: 'percent', value: 10, reason: 'Müdavim indirimi' })
        .expect(200)
    ).body as Detail;
    expect(d).toMatchObject({ subtotalMinor: 84000, discountMinor: 8400, totalMinor: 75600 });
    expect(d.taxMinor).toBe(Math.round((9455 * 75600) / 84000));
    const adjId = d.adjustments[0]!.id;

    d = (
      await request(server)
        .post(`${API}/checks/${ids.check1}/discounts/${adjId}/reverse`)
        .set(as('a.owner'))
        .expect(200)
    ).body as Detail;
    expect(d).toMatchObject({ discountMinor: 0, totalMinor: 84000 });
    expect(d.adjustments.map((x) => [x.type, x.amountMinor])).toEqual([
      ['discount', 8400],
      ['discount_reversal', 8400],
    ]);
    expect(d.adjustments[1]!.reversesId).toBe(adjId);
    await request(server)
      .post(`${API}/checks/${ids.check1}/discounts/${adjId}/reverse`)
      .set(as('a.owner'))
      .expect(409);
    // The ledger rows themselves can never be edited.
    await expect(
      db.checkAdjustment.update({ where: { id: adjId }, data: { amountMinor: 1 } }),
    ).rejects.toThrow();
  });

  it('voids a line with a reason and keeps it on the check', async () => {
    const beer = (
      await request(server).get(`${API}/checks/${ids.check1}`).set(as('a.cashier'))
    ).body.lines.find((l: { name: string }) => l.name === 'Bira');
    await request(server)
      .post(`${API}/checks/${ids.check1}/items/${beer.id}/void`)
      .set(as('a.waiter'))
      .send({ reason: 'İkram' })
      .expect(403);
    const d = (
      await request(server)
        .post(`${API}/checks/${ids.check1}/items/${beer.id}/void`)
        .set(as('a.cashier'))
        .send({ reason: 'Bira bozuk çıktı, ikram' })
        .expect(200)
    ).body as Detail;
    expect(d.totalMinor).toBe(60000);
    expect(d.lines.find((l) => l.id === beer.id)!.isVoided).toBe(true);
    await request(server)
      .post(`${API}/checks/${ids.check1}/items/${beer.id}/void`)
      .set(as('a.cashier'))
      .send({ reason: 'tekrar' })
      .expect(409);
    expect(
      await db.auditLog.count({ where: { tenantId: a.tenantId, action: 'check.item_voided' } }),
    ).toBe(1);
  });

  it('takes split payments, computes change, is idempotent and closes the table', async () => {
    const key = randomUUID();
    const first = (
      await request(server)
        .post(`${API}/checks/${ids.check1}/payments`)
        .set(as('a.cashier'))
        .send({
          idempotencyKey: key,
          method: 'cash',
          amountMinor: 20000,
          tenderedMinor: 50000,
          tipMinor: 1000,
        })
        .expect(200)
    ).body as Detail;
    expect(first).toMatchObject({
      status: 'partially_paid',
      paidMinor: 20000,
      remainingMinor: 40000,
    });
    expect(first.payments[0]).toMatchObject({ method: 'cash', changeMinor: 29000 });
    // Same key again (network retry): no second payment.
    await request(server)
      .post(`${API}/checks/${ids.check1}/payments`)
      .set(as('a.cashier'))
      .send({
        idempotencyKey: key,
        method: 'cash',
        amountMinor: 20000,
        tenderedMinor: 50000,
        tipMinor: 1000,
      })
      .expect(200);
    expect(await db.payment.count({ where: { checkId: ids.check1 } })).toBe(1);

    await pay('a.cashier', ids.check1!, { method: 'card_manual', amountMinor: 40001 }).expect(409);
    await pay('a.cashier', ids.check1!, {
      method: 'cash',
      amountMinor: 1000,
      tenderedMinor: 500,
    }).expect(400);
    await pay('a.waiter', ids.check1!, { method: 'cash', amountMinor: 1000 }).expect(403);
    await pay('a.cashier2', ids.check1!, { method: 'cash', amountMinor: 1000 }).expect(404);
    await pay('b.owner', ids.check1!, { method: 'cash', amountMinor: 1000 }).expect(404);

    const done = (
      await pay('a.cashier', ids.check1!, {
        method: 'card_manual',
        amountMinor: 40000,
        reference: 'SLIP-0042',
      }).expect(200)
    ).body as Detail;
    expect(done).toMatchObject({ status: 'closed', paidMinor: 60000, remainingMinor: 0 });

    const session = await db.tableSession.findFirstOrThrow({
      where: { tableId: ids.table1 },
      orderBy: { openedAt: 'desc' },
    });
    expect(session.status).toBe('closed');
    expect((await db.diningTable.findUniqueOrThrow({ where: { id: ids.table1 } })).status).toBe(
      'available',
    );
    const o = await db.order.findUniqueOrThrow({ where: { id: ids.order1 } });
    expect(o.status).toBe('completed');
    expect(await db.paymentTransaction.count({ where: { payment: { checkId: ids.check1 } } })).toBe(
      2,
    );
    // Closed checks are frozen; payments can never be deleted.
    await pay('a.cashier', ids.check1!, { method: 'cash', amountMinor: 100 }).expect(409);
    const paymentId = done.payments[0]!.id;
    await expect(db.payment.delete({ where: { id: paymentId } })).rejects.toThrow();
    ids.cashPayment = paymentId;
    ids.cardPayment = done.payments[1]!.id;
  });

  it('refunds with permission, never more than was paid', async () => {
    const refund = (
      key: string,
      paymentId: string,
      amountMinor: number,
      idempotencyKey = randomUUID(),
    ) =>
      request(server)
        .post(`${API}/payments/${paymentId}/refunds`)
        .set(as(key))
        .send({ idempotencyKey, amountMinor, reason: 'Müşteri şikâyeti' });
    await refund('a.cashier', ids.cashPayment!, 1000).expect(403);
    await refund('a.owner', ids.cashPayment!, 20001).expect(409);
    const key = randomUUID();
    const d = (await refund('a.owner', ids.cashPayment!, 5000, key).expect(200)).body as Detail;
    expect(d.payments[0]).toMatchObject({ refundedMinor: 5000, status: 'partially_refunded' });
    await refund('a.owner', ids.cashPayment!, 5000, key).expect(200);
    expect(await db.refund.count({ where: { paymentId: ids.cashPayment } })).toBe(1);
    await refund('a.owner', ids.cashPayment!, 15000).expect(200);
    await refund('a.owner', ids.cashPayment!, 1).expect(409);
    await refund('b.owner', ids.cardPayment!, 100).expect(404);
  });

  it('pay-first: a paid table closes once the last item is served', async () => {
    const o = await order(ids.table2!, [{ productId: ids.beer!, quantity: 1 }]);
    const checkId = await checkOf(o.id);
    const paid = (
      await pay('a.cashier', checkId, { method: 'card_manual', amountMinor: 12000 }).expect(200)
    ).body as Detail;
    expect(paid.status).toBe('paid');
    let table = await db.diningTable.findUniqueOrThrow({ where: { id: ids.table2 } });
    expect(table.status).not.toBe('available');
    await cookAndServe(o.id);
    table = await db.diningTable.findUniqueOrThrow({ where: { id: ids.table2 } });
    expect(table.status).toBe('available');
    expect((await db.check.findUniqueOrThrow({ where: { id: checkId } })).status).toBe('closed');
  });

  it('frees the table when its only order is rejected', async () => {
    const o = await order(ids.table3!, [{ productId: ids.beer!, quantity: 1 }]);
    await request(server)
      .post(`${API}/orders/${o.id}/actions`)
      .set(as('a.owner'))
      .send({ action: 'cancel', reason: 'Yanlış masa' })
      .expect(200);
    expect((await db.diningTable.findUniqueOrThrow({ where: { id: ids.table3 } })).status).toBe(
      'available',
    );
    const list = await request(server)
      .get(`${API}/branches/${branch}/checks`)
      .set(as('a.cashier'))
      .expect(200);
    expect(
      list.body.items.some((c: { table: { number: number } | null }) => c.table?.number === 3),
    ).toBe(false);
  });

  it('summarizes and closes the business day once', async () => {
    const s = (
      await request(server)
        .get(`${API}/branches/${branch}/day?date=${today}`)
        .set(as('a.cashier'))
        .expect(200)
    ).body;
    const cash = s.payments.find((p: { method: string }) => p.method === 'cash');
    const card = s.payments.find((p: { method: string }) => p.method === 'card_manual');
    expect(cash).toMatchObject({ count: 1, amountMinor: 20000, tipMinor: 1000 });
    const list = await request(server)
      .get(`${API}/branches/${branch}/payments?date=${today}`)
      .set(as('a.cashier'))
      .expect(200);
    expect(list.body.total).toBe(3);
    expect(list.body.items.find((p: { method: string }) => p.method === 'cash')).toMatchObject({
      refundedMinor: 20000,
      status: 'refunded',
      check: { table: { number: 1 } },
    });
    await request(server)
      .get(`${API}/branches/${branch}/payments?date=${today}`)
      .set(as('a.waiter'))
      .expect(403);
    expect(card).toMatchObject({ count: 2, amountMinor: 52000 });
    expect(s).toMatchObject({
      grossMinor: 72000,
      refundMinor: 20000,
      netMinor: 52000,
      expectedCashMinor: 1000,
      voidedLines: 1,
    });
    expect(s.closure).toBeNull();

    await request(server)
      .post(`${API}/branches/${branch}/day/close`)
      .set(as('a.cashier'))
      .send({ date: today, countedCashMinor: 1000 })
      .expect(403);
    const closed = (
      await request(server)
        .post(`${API}/branches/${branch}/day/close`)
        .set(as('a.owner'))
        .send({ date: today, countedCashMinor: 900, note: 'Bozuk para eksik' })
        .expect(200)
    ).body;
    expect(closed.closure).toMatchObject({ countedCashMinor: 900, differenceMinor: -100 });
    await request(server)
      .post(`${API}/branches/${branch}/day/close`)
      .set(as('a.owner'))
      .send({ date: today, countedCashMinor: 1000 })
      .expect(409);
    await request(server)
      .post(`${API}/branches/${branch}/day/close`)
      .set(as('a.owner'))
      .send({ date: '2999-01-01', countedCashMinor: 0 })
      .expect(400);
    await request(server)
      .get(`${API}/branches/${branch}/day?date=${today}`)
      .set(as('b.owner'))
      .expect(404);
    expect(await db.auditLog.count({ where: { tenantId: a.tenantId, action: 'day.closed' } })).toBe(
      1,
    );
  });
});
