import { createHmac, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PaymentsService } from '../src/payments/payments.service.js';
import { PAYMENT_ENDPOINTS } from '../src/payments/providers.js';
import { API, bearer, createTenant, login, type TenantFixture } from './fixtures.js';
import { createTestApp, createTestPrisma } from './helpers.js';

/**
 * Online guest payments against a local stand-in for iyzico and PayTR. The stand-in checks
 * the request signatures itself, following each provider's public documentation; no request
 * ever leaves this machine and no real account or card is involved.
 */
const IYZICO = { apiKey: 'test-api-key-iyzico', secretKey: 'test-secret-key-iyzico' };
const PAYTR = {
  merchantId: '123456',
  merchantKey: 'test-merchant-key',
  merchantSalt: 'test-merchant-salt',
};

interface Call {
  path: string;
  body: Record<string, unknown>;
}

describe('Online payments: iyzico and PayTR (integration)', () => {
  let app: INestApplication;
  let server: ReturnType<INestApplication['getHttpServer']>;
  let provider: Server;
  const db = createTestPrisma();
  const original = { ...PAYMENT_ENDPOINTS };
  const calls: Call[] = [];
  /** Answers of the stand-in for the next requests, by path. */
  let answers: Record<string, (body: Record<string, unknown>) => object | 'hang-up'> = {};
  let a: TenantFixture;
  let b: TenantFixture;
  const t: Record<string, string> = {};
  const as = (key: string) => bearer(t[key]!);
  let branch = '';
  let burger = '';
  const tables: { id: string; token: string }[] = [];

  const hmac64 = (key: string, text: string) =>
    createHmac('sha256', key).update(text).digest('base64');

  const DETAIL = '/payment/iyzipos/checkoutform/auth/ecom/detail';
  const INIT = '/payment/iyzipos/checkoutform/initialize/auth/ecom';

  beforeAll(async () => {
    provider = createServer((req, res) => {
      let raw = '';
      req.on('data', (c: Buffer) => (raw += c.toString()));
      req.on('end', () => {
        const path = req.url!;
        const json = req.headers['content-type']?.includes('json');
        const body = (
          json ? JSON.parse(raw) : Object.fromEntries(new URLSearchParams(raw))
        ) as Record<string, unknown>;
        calls.push({ path, body });
        const send = (o: object) => {
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(o));
        };
        if (json) {
          const rnd = String(req.headers['x-iyzi-rnd']);
          const signature = createHmac('sha256', IYZICO.secretKey)
            .update(rnd + path + raw)
            .digest('hex');
          const expected = `IYZWSv2 ${Buffer.from(
            `apiKey:${IYZICO.apiKey}&randomKey:${rnd}&signature:${signature}`,
          ).toString('base64')}`;
          if (req.headers.authorization !== expected) {
            return send({ status: 'failure', errorCode: '1000', errorMessage: 'Geçersiz imza' });
          }
        }
        const answer = answers[path]?.(body);
        if (answer === 'hang-up') return req.socket.destroy();
        if (answer) return send(answer);
        if (path === INIT) {
          return send({
            status: 'success',
            token: `tok-${String(body.basketId)}`,
            paymentPageUrl: 'https://sandbox-cpp.iyzipay.com?token=x',
          });
        }
        if (path === '/odeme/api/get-token') {
          const b2 = body as Record<string, string>;
          const expected = hmac64(
            PAYTR.merchantKey,
            b2.merchant_id! +
              b2.user_ip +
              b2.merchant_oid +
              b2.email +
              b2.payment_amount +
              b2.user_basket +
              b2.no_installment +
              b2.max_installment +
              b2.currency +
              b2.test_mode +
              PAYTR.merchantSalt,
          );
          return send(
            expected === b2.paytr_token
              ? { status: 'success', token: 'frametoken123' }
              : { status: 'failed', reason: 'paytr_token hatali' },
          );
        }
        send({ status: 'failure', errorMessage: 'beklenmeyen istek' });
      });
    });
    await new Promise<void>((r) => provider.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
    Object.assign(PAYMENT_ENDPOINTS, { iyzico: base, iyzicoSandbox: base, paytr: base });

    app = await createTestApp({ API_PUBLIC_URL: 'https://api.test.cosmospos.local' });
    server = app.getHttpServer();
    const users = { owner: { role: 'owner' }, cashier: { role: 'cashier', branch: 0 } };
    a = await createTenant(db, { plan: 'pro', branches: 1, users });
    b = await createTenant(db, { plan: 'pro', branches: 1, users });
    for (const [k, f] of Object.entries({ a, b })) {
      for (const [u, v] of Object.entries(f.users)) {
        t[`${k}.${u}`] = (await login(app, v.email)).accessToken;
      }
    }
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
          taxRateBps: 1000,
          stationType: 'hot',
        },
      })
    ).id;
    for (let n = 1; n <= 8; n++) {
      const { id } = (
        await request(server)
          .post(`${API}/branches/${branch}/tables`)
          .set(as('a.owner'))
          .send({ number: n, capacity: 4, areaId: null, posX: n * 2, posY: 0, width: 2, height: 2 })
          .expect(201)
      ).body as { id: string };
      const qr = await db.qrCode.findFirstOrThrow({ where: { tableId: id, status: 'active' } });
      tables.push({ id, token: qr.token });
    }
  });

  beforeEach(() => {
    calls.length = 0;
    answers = {};
  });

  afterAll(async () => {
    Object.assign(PAYMENT_ENDPOINTS, original);
    await app?.close();
    provider.close();
    await db.$disconnect();
  });

  const saveKeys = (body: object) =>
    request(server).put(`${API}/payment-accounts`).set(as('a.owner')).send(body);
  const setStatus = (p: string, status: string, who = 'a.owner') =>
    request(server).post(`${API}/payment-accounts/${p}/status`).set(as(who)).send({ status });
  const use = async (p: 'iyzico' | 'paytr') => {
    await saveKeys({
      provider: p,
      isSandbox: false,
      credentials: p === 'iyzico' ? IYZICO : PAYTR,
    }).expect(200);
    await setStatus(p, 'active').expect(200);
    calls.length = 0;
  };

  /** A fresh guest orders `quantity` burgers (300 TL each) at the table. */
  let guestNo = 0;
  const order = async (table: number, quantity = 1) => {
    const guestKey = `guest-device-key-${String(++guestNo).padStart(4, '0')}`;
    const res = await request(server)
      .post(`${API}/public/qr/${tables[table]!.token}/orders`)
      .set('x-forwarded-for', `10.9.${guestNo}.1`)
      .send({
        idempotencyKey: randomUUID(),
        guestKey,
        note: null,
        items: [{ productId: burger, quantity, note: null }],
      })
      .expect(201);
    const o = await db.order.findUniqueOrThrow({ where: { id: res.body.id as string } });
    return { guestKey, checkId: o.checkId! };
  };
  const options = (table: number, guestKey: string) =>
    request(server).get(
      `${API}/public/qr/${tables[table]!.token}/payments?guestKey=${encodeURIComponent(guestKey)}`,
    );
  let ip = 0;
  const start = (
    table: number,
    g: { guestKey: string; checkId: string },
    amountMinor: number,
    idempotencyKey: string = randomUUID(),
  ) =>
    request(server)
      .post(`${API}/public/qr/${tables[table]!.token}/payments`)
      .set('x-forwarded-for', `10.8.${Math.floor(++ip / 200)}.${ip % 200}`)
      .send({
        idempotencyKey,
        guestKey: g.guestKey,
        checkId: g.checkId,
        amountMinor,
        buyer: { name: 'Test Misafir', email: 'misafir@example.com', phone: '0532 111 22 33' },
      });
  const iyzicoPaid = (paymentId: string, price: string, extra: object = {}) => ({
    status: 'success',
    paymentStatus: 'SUCCESS',
    fraudStatus: 1,
    paymentId: `iyz-${paymentId}`,
    basketId: paymentId,
    conversationId: paymentId,
    price: Number(price),
    paidPrice: Number(price),
    currency: 'TRY',
    ...extra,
  });
  const iyzicoReturn = (id: string) =>
    request(server).post(`${API}/public/payments/iyzico/return/${id}`).type('form').send({
      token: 'whatever-the-browser-says',
    });
  const paytrCallback = (
    paymentId: string,
    status: string,
    total: string,
    merchantKey = PAYTR.merchantKey,
  ) => {
    const oid = paymentId.replaceAll('-', '');
    return request(server)
      .post(`${API}/public/payments/paytr/callback`)
      .type('form')
      .send({
        merchant_oid: oid,
        status,
        total_amount: total,
        hash: hmac64(merchantKey, oid + PAYTR.merchantSalt + status + total),
      });
  };
  const payment = (id: string) => db.payment.findUniqueOrThrow({ where: { id } });
  const check = (id: string) => db.check.findUniqueOrThrow({ where: { id } });

  // --- settings ----------------------------------------------------------------------------

  it('keeps online payment off and unadvertised until a merchant account is active', async () => {
    const g = await order(0);
    const opts = (await options(0, g.guestKey).expect(200)).body;
    expect(opts).toMatchObject({ enabled: false, provider: null, sandbox: false });
    // The open bill is still shown, so the guest can choose to pay at the table.
    expect(opts.checks).toHaveLength(1);
    expect(opts.checks[0].remainingMinor).toBeGreaterThan(0);
    await start(0, g, 30000).expect(409);
  });

  it('only managers of the business settings may touch merchant keys', async () => {
    await request(server).get(`${API}/payment-accounts`).set(as('a.cashier')).expect(403);
    await request(server).get(`${API}/payment-accounts`).expect(401);
    await setStatus('iyzico', 'active', 'a.cashier').expect(403);
  });

  it('stores keys encrypted and never returns them', async () => {
    const res = await saveKeys({
      provider: 'iyzico',
      isSandbox: false,
      credentials: IYZICO,
    }).expect(200);
    expect(JSON.stringify(res.body)).not.toContain(IYZICO.secretKey);
    const row = await db.paymentAccount.findFirstOrThrow({ where: { tenantId: a.tenantId } });
    expect(Buffer.from(row.encryptedCredentials).toString('latin1')).not.toContain(
      IYZICO.secretKey,
    );
    expect(row.status).toBe('pending');
    const audit = await db.auditLog.findFirstOrThrow({
      where: { tenantId: a.tenantId, action: 'payment_account.keys_saved' },
    });
    expect(JSON.stringify(audit)).not.toContain(IYZICO.secretKey);
    const other = await request(server)
      .get(`${API}/payment-accounts`)
      .set(as('b.owner'))
      .expect(200);
    expect(other.body.accounts).toEqual([]);
  });

  it('refuses to go live with wrong keys, and with test keys in a real business', async () => {
    await saveKeys({
      provider: 'iyzico',
      isSandbox: false,
      credentials: { apiKey: IYZICO.apiKey, secretKey: 'completely-wrong-key' },
    }).expect(200);
    const refused = await setStatus('iyzico', 'active').expect(422);
    expect(refused.body.message).toContain('Geçersiz imza');
    await saveKeys({ provider: 'iyzico', isSandbox: true, credentials: IYZICO }).expect(200);
    await setStatus('iyzico', 'active').expect(409);
    const tested = await request(server)
      .post(`${API}/payment-accounts/iyzico/test`)
      .set(as('a.owner'))
      .expect(200);
    expect(tested.body.ok).toBe(true);
  });

  it('keeps a single active provider', async () => {
    await use('paytr');
    await use('iyzico');
    const rows = await db.paymentAccount.findMany({ where: { tenantId: a.tenantId } });
    expect(rows.filter((r) => r.status === 'active').map((r) => r.provider)).toEqual(['iyzico']);
  });

  // --- iyzico ------------------------------------------------------------------------------

  it('iyzico: pays a check only after iyzico itself confirms it', async () => {
    await use('iyzico');
    const g = await order(1, 2);
    const o = await options(1, g.guestKey).expect(200);
    expect(o.body).toMatchObject({
      enabled: true,
      provider: 'iyzico',
      checks: [{ id: g.checkId, remainingMinor: 60000, mineMinor: 60000 }],
    });
    const s = await start(1, g, 60000).expect(201);
    expect(s.body).toMatchObject({ kind: 'redirect' });
    const id = s.body.paymentId as string;
    const sent = calls.find((c) => c.path === INIT)!.body;
    expect(sent).toMatchObject({ price: '600.00', paidPrice: '600.00', currency: 'TRY' });
    expect(sent.callbackUrl).toBe(
      `https://api.test.cosmospos.local/api/v1/public/payments/iyzico/return/${id}`,
    );
    // Nothing personal is kept.
    expect(JSON.stringify(await payment(id))).not.toContain('misafir@example.com');

    // The browser comes back, but iyzico says the payment is not finished.
    answers[DETAIL] = () => ({ status: 'failure', errorCode: '5000' });
    await iyzicoReturn(id).expect(303);
    expect((await payment(id)).status).toBe('pending');
    expect((await check(g.checkId)).paidMinor).toBe(0);

    answers[DETAIL] = (body) => {
      expect(body.token).toBe(`tok-${id}`); // ours, not the browser's
      return iyzicoPaid(id, '600.0');
    };
    const back = await iyzicoReturn(id).expect(303);
    expect(back.headers.location).toMatch(new RegExp(`/odeme/${id}$`));
    expect(await payment(id)).toMatchObject({
      status: 'succeeded',
      method: 'online',
      provider: 'iyzico',
      providerPaymentId: `iyz-${id}`,
    });
    expect(await check(g.checkId)).toMatchObject({ paidMinor: 60000, status: 'paid' });
    const bell = await db.notification.findFirst({
      where: { userId: a.users.cashier!.id, type: 'payment_succeeded' },
    });
    expect(bell).not.toBeNull();

    // Repeated callbacks change nothing.
    await iyzicoReturn(id).expect(303);
    expect((await check(g.checkId)).paidMinor).toBe(60000);
    const status = await request(server).get(`${API}/public/payments/${id}`).expect(200);
    expect(status.body).toMatchObject({ status: 'succeeded', amountMinor: 60000 });
    expect(JSON.stringify(status.body)).not.toContain('guest-device-key');
  });

  it('iyzico: a different amount, currency or basket never counts as paid', async () => {
    await use('iyzico');
    for (const wrong of [
      { paidPrice: 1 },
      { currency: 'USD' },
      { basketId: randomUUID() },
      { paidPrice: 'NaN' },
    ]) {
      const g = await order(2);
      const id = (await start(2, g, 30000).expect(201)).body.paymentId as string;
      answers[DETAIL] = () => iyzicoPaid(id, '300', wrong);
      await iyzicoReturn(id).expect(303);
      expect((await payment(id)).status).toBe('failed');
      expect((await check(g.checkId)).paidMinor).toBe(0);
    }
  });

  it('iyzico: fraud review stays pending, rejection fails', async () => {
    await use('iyzico');
    const g = await order(3);
    const id = (await start(3, g, 30000).expect(201)).body.paymentId as string;
    answers[DETAIL] = () => iyzicoPaid(id, '300', { fraudStatus: 0 });
    await iyzicoReturn(id).expect(303);
    expect((await payment(id)).status).toBe('pending');
    answers[DETAIL] = () => iyzicoPaid(id, '300', { fraudStatus: -1 });
    await iyzicoReturn(id).expect(303);
    expect((await payment(id)).status).toBe('failed');
    expect((await check(g.checkId)).paidMinor).toBe(0);
  });

  it('iyzico: webhooks need a valid signature and only trigger a re-check', async () => {
    await use('iyzico');
    const g = await order(3);
    const id = (await start(3, g, 30000).expect(201)).body.paymentId as string;
    answers[DETAIL] = () => iyzicoPaid(id, '300');
    const body = {
      iyziEventType: 'CHECKOUT_FORM_AUTH',
      iyziPaymentId: '42',
      token: `tok-${id}`,
      paymentConversationId: id,
      status: 'SUCCESS',
    };
    const hook = (sig: string) =>
      request(server)
        .post(`${API}/public/payments/iyzico/webhook`)
        .set('x-iyz-signature-v3', sig)
        .send(body);
    await hook('00'.repeat(32)).expect(200);
    expect((await payment(id)).status).toBe('pending');
    const sig = createHmac('sha256', IYZICO.secretKey)
      .update(`${IYZICO.secretKey}CHECKOUT_FORM_AUTH42tok-${id}${id}SUCCESS`)
      .digest('hex');
    await hook(sig).expect(200);
    expect((await payment(id)).status).toBe('succeeded');
  });

  it('the reconciler books a payment whose browser and webhook never came back', async () => {
    await use('iyzico');
    const g = await order(4);
    const id = (await start(4, g, 30000).expect(201)).body.paymentId as string;
    const late = (await start(4, g, 30000).expect(201)).body.paymentId as string;
    await db.payment.update({
      where: { id: late },
      data: { createdAt: new Date(Date.now() - 50 * 60_000) },
    });
    answers[DETAIL] = (body) =>
      body.token === `tok-${id}` ? iyzicoPaid(id, '300') : { status: 'failure' };
    await app.get(PaymentsService).reconcile(0);
    expect((await payment(id)).status).toBe('succeeded');
    expect((await payment(late)).status).toBe('failed');
    expect((await check(g.checkId)).paidMinor).toBe(30000);
  });

  // --- PayTR -------------------------------------------------------------------------------

  it('PayTR: frame, signed notification, exact amount, idempotent', async () => {
    await use('paytr');
    const g = await order(5, 2);
    const s = await start(5, g, 30000).expect(201);
    expect(s.body.kind).toBe('iframe');
    expect(s.body.url).toMatch(/\/odeme\/guvenli\/frametoken123$/);
    const id = s.body.paymentId as string;
    const st = await request(server).get(`${API}/public/payments/${id}`).expect(200);
    expect(st.body).toMatchObject({ status: 'pending', frameUrl: s.body.url });

    await paytrCallback(id, 'success', '30000', 'forged-key').expect(400);
    expect((await payment(id)).status).toBe('pending');

    const ok = await paytrCallback(id, 'success', '30000').expect(200);
    expect(ok.text).toBe('OK');
    await paytrCallback(id, 'success', '30000').expect(200);
    expect((await payment(id)).status).toBe('succeeded');
    expect(await check(g.checkId)).toMatchObject({ paidMinor: 30000, status: 'partially_paid' });

    const second = (await start(5, g, 30000).expect(201)).body.paymentId as string;
    await paytrCallback(second, 'success', '100').expect(200);
    expect((await payment(second)).status).toBe('failed');
    const third = (await start(5, g, 30000).expect(201)).body.paymentId as string;
    await paytrCallback(third, 'failed', '30000').expect(200);
    expect((await payment(third)).status).toBe('failed');
    expect((await check(g.checkId)).paidMinor).toBe(30000);
    // Someone else's order number is acknowledged and ignored.
    expect((await paytrCallback(randomUUID(), 'success', '1').expect(200)).text).toBe('OK');
  });

  // --- what a guest may pay ------------------------------------------------------------------

  it('a guest can only pay a check of the table they ordered at, up to what is left', async () => {
    await use('paytr');
    const g = await order(6, 1);
    const friend = await order(6, 2);
    const elsewhere = await order(7);
    expect(friend.checkId).toBe(g.checkId);
    expect((await options(6, g.guestKey).expect(200)).body.checks[0]).toMatchObject({
      remainingMinor: 90000,
      mineMinor: 30000,
    });
    // Never ordered here: no amounts are revealed and nothing can be started.
    expect((await options(6, elsewhere.guestKey).expect(200)).body.checks).toEqual([]);
    await start(6, { ...elsewhere, checkId: g.checkId }, 30000).expect(409);
    await start(7, { ...elsewhere, checkId: g.checkId }, 30000).expect(409);
    await start(6, g, 90001).expect(409);
    await start(6, g, 50).expect(400);

    // While the friend's payment page is open their amount is reserved.
    const key = randomUUID();
    const first = await start(6, friend, 60000, key).expect(201);
    const again = await start(6, friend, 60000, key).expect(201);
    expect(again.body).toEqual(first.body);
    await start(6, g, 40000).expect(409);
    await start(6, g, 30000).expect(201);
  });

  it('money taken on the phone and at the till at once is kept and flagged', async () => {
    await use('paytr');
    const g = await order(7);
    const opts = await options(7, g.guestKey).expect(200);
    const all = opts.body.checks[0].remainingMinor as number;
    const id = (await start(7, g, all).expect(201)).body.paymentId as string;
    await request(server)
      .post(`${API}/checks/${g.checkId}/payments`)
      .set(as('a.cashier'))
      .send({ idempotencyKey: randomUUID(), method: 'cash', amountMinor: all })
      .expect((r) => expect([200, 201]).toContain(r.status));
    await paytrCallback(id, 'success', String(all)).expect(200);
    expect((await payment(id)).status).toBe('succeeded');
    const bell = await db.notification.findFirstOrThrow({
      where: { userId: a.users.cashier!.id, type: 'payment_succeeded' },
      orderBy: { createdAt: 'desc' },
    });
    expect(bell.body).toContain('fazla alındı');
  });

  // --- refunds -------------------------------------------------------------------------------

  it('refunds go back through the provider; an unknown outcome waits for staff', async () => {
    await use('paytr');
    const g = await order(0, 2);
    const id = (await start(0, g, 60000).expect(201)).body.paymentId as string;
    await paytrCallback(id, 'success', '60000').expect(200);
    const refund = (amountMinor: number) =>
      request(server)
        .post(`${API}/payments/${id}/refunds`)
        .set(as('a.owner'))
        .send({ idempotencyKey: randomUUID(), amountMinor, reason: 'Test iadesi' });

    // Refused by the provider: nothing changes in our books.
    answers['/odeme/iade'] = () => ({ status: 'error', err_msg: 'Yetersiz bakiye' });
    const refused = await refund(10000).expect(422);
    expect(refused.body.message).toContain('Yetersiz bakiye');
    expect((await payment(id)).refundedMinor).toBe(0);

    // Done by the provider.
    answers['/odeme/iade'] = (body) => {
      const oid = id.replaceAll('-', '');
      expect(body).toMatchObject({ merchant_oid: oid, return_amount: '100.00' });
      expect(body.paytr_token).toBe(
        hmac64(PAYTR.merchantKey, `${PAYTR.merchantId}${oid}100.00${PAYTR.merchantSalt}`),
      );
      return { status: 'success', reference_no: 'R1' };
    };
    await refund(10000).expect((r) => expect([200, 201]).toContain(r.status));
    expect(await payment(id)).toMatchObject({ refundedMinor: 10000, status: 'partially_refunded' });

    // Connection lost: we cannot know, so it stays pending and keeps its amount reserved.
    answers['/odeme/iade'] = () => 'hang-up';
    await refund(40000).expect((r) => expect([200, 201]).toContain(r.status));
    expect((await payment(id)).refundedMinor).toBe(10000);
    const waiting = await db.refund.findFirstOrThrow({
      where: { paymentId: id, status: 'pending' },
    });
    await refund(20000).expect(409);
    const resolve = (who: string) =>
      request(server)
        .post(`${API}/refunds/${waiting.id}/resolve`)
        .set(as(who))
        .send({ outcome: 'succeeded', note: 'PayTR panelinde iade görünüyor' });
    await resolve('a.cashier').expect(403);
    await resolve('b.owner').expect(404);
    await resolve('a.owner').expect(409); // may still be running
    await db.refund.update({
      where: { id: waiting.id },
      data: { createdAt: new Date(Date.now() - 120_000) },
    });
    await resolve('a.owner').expect(200);
    await resolve('a.owner').expect(409);
    expect((await payment(id)).refundedMinor).toBe(50000);
  });

  it('iyzico same-day full refund falls back to cancelling the payment', async () => {
    await use('iyzico');
    const g = await order(1);
    const id = (await start(1, g, 30000).expect(201)).body.paymentId as string;
    answers[DETAIL] = () => iyzicoPaid(id, '300');
    await iyzicoReturn(id).expect(303);
    answers['/v2/payment/refund'] = () => ({ status: 'failure', errorCode: '10223' });
    answers['/payment/cancel'] = (body) => ({ status: 'success', paymentId: body.paymentId });
    await request(server)
      .post(`${API}/payments/${id}/refunds`)
      .set(as('a.owner'))
      .send({ idempotencyKey: randomUUID(), amountMinor: 30000, reason: 'Test iadesi' })
      .expect((r) => expect([200, 201]).toContain(r.status));
    expect((await payment(id)).status).toBe('refunded');
  });

  it('merchant accounts are invisible to other tenants at the database level', async () => {
    const rows = await db.$queryRaw<{ n: bigint }[]>`
      SELECT count(*) AS n FROM pg_policies WHERE tablename = 'payment_accounts'`;
    expect(Number(rows[0]!.n)).toBe(1);
  });
});
