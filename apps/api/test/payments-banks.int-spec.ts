import { createHash, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { garantiReturnValid } from '../src/payments/garanti.js';
import { PaymentsService } from '../src/payments/payments.service.js';
import { PAYMENT_ENDPOINTS } from '../src/payments/providers.js';
import { sipayHash } from '../src/payments/sipay.js';
import { API, bearer, createTenant, login, type TenantFixture } from './fixtures.js';
import { createTestApp, createTestPrisma } from './helpers.js';

/**
 * Bank and institution payments (Garanti BBVA common payment page, Sipay hosted page)
 * against local stand-ins that check every signature the way the providers document it.
 * No request leaves this machine.
 */
const GARANTI = {
  terminalId: '30691297',
  merchantId: '7000679',
  provisionPassword: 'prov-aut-sifre',
  storeKey: 'store-key-123',
  refundPassword: 'prov-rfn-sifre',
};
const SIPAY = { appId: 'sipay-app-id', appSecret: 'sipay-app-secret', merchantKey: 'mk-12345678' };

const sha = (algo: string, text: string) =>
  createHash(algo).update(Buffer.from(text, 'latin1')).digest('hex').toUpperCase();
const secData = (pw: string) => sha('sha1', pw + GARANTI.terminalId.padStart(9, '0'));
const tag = (xml: string, name: string) =>
  new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml)?.[1] ?? '';

/** Signs a result the way Garanti posts it back to successurl/errorurl. */
function garantiResult(
  paymentId: string,
  procreturncode: string,
  response: string,
  key = GARANTI.storeKey,
) {
  const oid = paymentId.replaceAll('-', '');
  const body: Record<string, string> = {
    clientid: GARANTI.terminalId,
    oid,
    authcode: procreturncode === '00' ? '123456' : '',
    procreturncode,
    response,
    mdstatus: '1',
    rnd: randomUUID(),
    errmsg: procreturncode === '00' ? '' : 'Kart limiti yetersiz',
    txnamount: '1', // not signed: must be ignored
  };
  body.hashparams = 'clientid:oid:authcode:procreturncode:response:mdstatus:rnd:';
  body.hashparamsval = [
    'clientid',
    'oid',
    'authcode',
    'procreturncode',
    'response',
    'mdstatus',
    'rnd',
  ]
    .map((k) => body[k])
    .join('');
  body.hash = createHash('sha1')
    .update(Buffer.from(body.hashparamsval + key, 'latin1'))
    .digest('base64');
  return body;
}

describe('Online payments: banks and other institutions (integration)', () => {
  let app: INestApplication;
  let server: ReturnType<INestApplication['getHttpServer']>;
  let bank: Server;
  const db = createTestPrisma();
  const original = { ...PAYMENT_ENDPOINTS };
  const xmlCalls: string[] = [];
  const sipayCalls: { path: string; body: Record<string, unknown> }[] = [];
  /** Answers of Garanti's order inquiry by order id: approved amount in kuruş. */
  const garantiPaid = new Map<string, number>();
  let sipayStatus: (invoiceId: string) => object = () => ({ status_code: 32 });
  let a: TenantFixture;
  const t: Record<string, string> = {};
  const as = (key: string) => bearer(t[key]!);
  let branch = '';
  let burger = '';
  const tables: { id: string; token: string }[] = [];

  beforeAll(async () => {
    bank = createServer((req, res) => {
      let raw = '';
      req.on('data', (c: Buffer) => (raw += c.toString()));
      req.on('end', () => {
        const path = req.url!;
        const json = (o: object) => {
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(o));
        };
        // --- Garanti ---------------------------------------------------------------------
        if (path === '/servlet/gt3dengine') {
          const f = Object.fromEntries(new URLSearchParams(raw));
          const expected = sha(
            'sha512',
            f.terminalid! +
              f.orderid +
              f.txnamount +
              f.txncurrencycode +
              f.successurl +
              f.errorurl +
              f.txntype +
              f.txninstallmentcount +
              GARANTI.storeKey +
              secData(GARANTI.provisionPassword),
          );
          res.setHeader('content-type', 'text/html; charset=utf-8');
          return res.end(
            f.secure3dhash === expected && f.terminalprovuserid === 'PROVAUT'
              ? '<html><title>Güvenli Ortak Ödeme Sayfası</title><input type="tel" id="cardnumber" name="cardnumber"></html>'
              : `<form action="${f.errorurl}"><input type="hidden" name="errmsg" value ="ErrorId: Guvenlik Kodu hatali"></form>`,
          );
        }
        if (path === '/VPServlet') {
          const xml = decodeURIComponent(raw.replace(/^data=/, ''));
          xmlCalls.push(xml);
          const user = tag(xml, 'ProvUserID');
          const pw = user === 'PROVRFN' ? GARANTI.refundPassword : GARANTI.provisionPassword;
          const oid = tag(xml, 'OrderID');
          const expected = sha(
            'sha512',
            oid + GARANTI.terminalId + tag(xml, 'Amount') + tag(xml, 'CurrencyCode') + secData(pw),
          );
          const reply = (code: string, reason: string, msg: string, inner = '') =>
            res.end(
              `<GVPSResponse><Order><OrderID>${oid}</OrderID>${inner}</Order><Transaction><Response><Source>GVPS</Source><Code>${code}</Code><ReasonCode>${reason}</ReasonCode><Message>${code === '00' ? 'Approved' : 'Declined'}</Message><ErrorMsg>${msg}</ErrorMsg></Response></Transaction></GVPSResponse>`,
            );
          if (tag(xml, 'HashData') !== expected) {
            return reply('92', '0651', 'Kimlik doğrulama başarısız');
          }
          const type = tag(xml, 'Type');
          if (type === 'orderinq') {
            const paid = garantiPaid.get(oid);
            return paid
              ? reply(
                  '00',
                  '00',
                  '',
                  `<OrderInqResult><AuthAmount>${paid}</AuthAmount></OrderInqResult>`,
                )
              : reply('92', '0110', 'İşlem bulunamadı');
          }
          if (type === 'refund') return reply('00', '00', '');
          return reply('92', '9999', 'beklenmeyen');
        }
        // --- Sipay -----------------------------------------------------------------------
        const body = (raw ? JSON.parse(raw) : {}) as Record<string, unknown>;
        sipayCalls.push({ path, body });
        if (path === '/ccpayment/api/token') {
          return json(
            body.app_id === SIPAY.appId && body.app_secret === SIPAY.appSecret
              ? { status_code: 100, data: { token: 'bearer-token', is_3d: 4 } }
              : { status_code: 30, status_description: 'Invalid credentials' },
          );
        }
        if (req.headers.authorization !== 'Bearer bearer-token') {
          return json({ status_code: 14, status_description: 'Merchant is not authorized' });
        }
        if (path === '/ccpayment/purchase/link') {
          const item = (body as unknown as Record<string, unknown>[])[0]!;
          const invoice = JSON.parse(String(item.invoice)) as Record<string, unknown>;
          return json({
            status: true,
            status_code: 100,
            link: `https://provisioning.sipay.com.tr/ccpayment/makepayment/VP${String(invoice.invoice_id)}`,
            order_id: `SP-${String(invoice.invoice_id).slice(0, 8)}`,
          });
        }
        if (path === '/ccpayment/api/checkstatus') {
          const inv = String(body.invoice_id);
          if (body.hash_key !== sipayHash(SIPAY.appSecret, [inv, SIPAY.merchantKey])) {
            return json({ status_code: 68, status_description: 'Invalid hash key' });
          }
          return json(sipayStatus(inv));
        }
        if (path === '/ccpayment/api/refund') {
          const ok =
            body.hash_key ===
            sipayHash(SIPAY.appSecret, [
              String(body.amount),
              String(body.invoice_id),
              SIPAY.merchantKey,
            ]);
          return json(
            ok
              ? {
                  status_code: 100,
                  status_description: 'Refund completed successfully',
                  ref_no: 'RF1',
                }
              : { status_code: 68, status_description: 'Invalid hash key' },
          );
        }
        json({ status_code: 1, status_description: 'beklenmeyen istek' });
      });
    });
    await new Promise<void>((r) => bank.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${(bank.address() as AddressInfo).port}`;
    Object.assign(PAYMENT_ENDPOINTS, {
      garanti: base,
      garantiTest: base,
      sipay: base,
      sipaySandbox: base,
    });

    app = await createTestApp({ API_PUBLIC_URL: 'https://api.test.cosmospos.local' });
    server = app.getHttpServer();
    a = await createTenant(db, {
      plan: 'pro',
      branches: 1,
      users: { owner: { role: 'owner' }, cashier: { role: 'cashier', branch: 0 } },
    });
    for (const [u, v] of Object.entries(a.users)) {
      t[`a.${u}`] = (await login(app, v.email)).accessToken;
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
    for (let n = 1; n <= 4; n++) {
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
    xmlCalls.length = 0;
    sipayCalls.length = 0;
  });

  afterAll(async () => {
    Object.assign(PAYMENT_ENDPOINTS, original);
    await app?.close();
    bank.close();
    await db.$disconnect();
  });

  const saveKeys = (body: object) =>
    request(server).put(`${API}/payment-accounts`).set(as('a.owner')).send(body);
  const setStatus = (p: string, status: string) =>
    request(server).post(`${API}/payment-accounts/${p}/status`).set(as('a.owner')).send({ status });
  const use = async (provider: 'garanti' | 'sipay', credentials: object) => {
    await saveKeys({ provider, isSandbox: false, credentials }).expect(200);
    await setStatus(provider, 'active').expect(200);
  };

  let guestNo = 0;
  const order = async (table: number, quantity = 1) => {
    const guestKey = `bank-guest-key-${String(++guestNo).padStart(4, '0')}`;
    const res = await request(server)
      .post(`${API}/public/qr/${tables[table]!.token}/orders`)
      .set('x-forwarded-for', `10.7.${guestNo}.1`)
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
  let ip = 0;
  const start = (table: number, g: { guestKey: string; checkId: string }, amountMinor: number) =>
    request(server)
      .post(`${API}/public/qr/${tables[table]!.token}/payments`)
      .set('x-forwarded-for', `10.6.${Math.floor(++ip / 200)}.${ip % 200}`)
      .send({
        idempotencyKey: randomUUID(),
        guestKey: g.guestKey,
        checkId: g.checkId,
        amountMinor,
        buyer: { name: 'Test Misafir', email: 'misafir@example.com', phone: '0532 111 22 33' },
      });
  const back = (provider: string, id: string, body: object = {}) =>
    request(server).post(`${API}/public/payments/${provider}/return/${id}`).type('form').send(body);
  const status = (id: string) => request(server).get(`${API}/public/payments/${id}`).expect(200);
  const payment = (id: string) => db.payment.findUniqueOrThrow({ where: { id } });
  const check = (id: string) => db.check.findUniqueOrThrow({ where: { id } });

  // --- signatures --------------------------------------------------------------------------

  it('Sipay Hash v2 matches the example in Sipay’s documentation', () => {
    expect(
      sipayHash('example_app_secret', ['1', '100.00', 'INV-DOCS-001', 'ORD-DOCS-001', 'TRY']),
    ).toBe('2cbe480fb9d6104c3eacf3cc5a479b04f68d3dee5021e9cf45a48018e375b2b4');
  });

  it('Garanti result signature: a value changed after signing is rejected', () => {
    const id = randomUUID();
    const signed = garantiResult(id, '00', 'Approved');
    expect(garantiReturnValid(GARANTI.storeKey, signed)).toBe(true);
    expect(garantiReturnValid('another-key', signed)).toBe(false);
    expect(garantiReturnValid(GARANTI.storeKey, { ...signed, procreturncode: '05' })).toBe(false);
    // Dropping the decisive fields from the signed list is not accepted either.
    const partial: Record<string, string> = { ...signed, hashparams: 'clientid:rnd:' };
    partial.hashparamsval = signed.clientid! + signed.rnd!;
    partial.hash = createHash('sha1')
      .update(partial.hashparamsval + GARANTI.storeKey)
      .digest('base64');
    expect(garantiReturnValid(GARANTI.storeKey, partial)).toBe(false);
  });

  // --- Garanti BBVA ------------------------------------------------------------------------

  it('Garanti: wrong keys never go live; the test touches the bank without charging', async () => {
    await saveKeys({
      provider: 'garanti',
      isSandbox: false,
      credentials: { ...GARANTI, storeKey: 'yanlis-anahtar' },
    }).expect(200);
    const refused = await setStatus('garanti', 'active').expect(422);
    expect(refused.body.message).toContain('Guvenlik Kodu hatali');
    await saveKeys({
      provider: 'garanti',
      isSandbox: false,
      credentials: { ...GARANTI, provisionPassword: 'yanlis-sifre' },
    }).expect(200);
    await setStatus('garanti', 'active').expect(422);
    await saveKeys({ provider: 'garanti', isSandbox: false, credentials: GARANTI }).expect(200);
    const ok = await request(server)
      .post(`${API}/payment-accounts/garanti/test`)
      .set(as('a.owner'))
      .expect(200);
    expect(ok.body).toMatchObject({ ok: true });
    const settings = await request(server).get(`${API}/payment-accounts`).set(as('a.owner'));
    expect(JSON.stringify(settings.body)).not.toContain(GARANTI.storeKey);
    // Garanti needs nothing entered in its panel: the return address goes with each order.
    expect(settings.body.notificationUrls.garanti).toBeUndefined();
  });

  it('Garanti: the guest posts a signed order to the bank; only a signed approval pays', async () => {
    await use('garanti', GARANTI);
    const g = await order(0, 2);
    const s = await start(0, g, 60000).expect(201);
    expect(s.body.kind).toBe('form');
    const id = s.body.paymentId as string;
    const st = (await status(id)).body;
    expect(st.form.action).toMatch(/\/servlet\/gt3dengine$/);
    const f = st.form.fields as Record<string, string>;
    const returnUrl = `https://api.test.cosmospos.local/api/v1/public/payments/garanti/return/${id}`;
    expect(f).toMatchObject({
      mode: 'PROD',
      secure3dsecuritylevel: '3D_OOS_PAY',
      terminalid: GARANTI.terminalId,
      orderid: id.replaceAll('-', ''),
      txnamount: '60000',
      txncurrencycode: '949',
      successurl: returnUrl,
      errorurl: returnUrl,
    });
    // The form carries a hash, never the keys themselves.
    const stored = JSON.stringify(await payment(id));
    for (const secret of [GARANTI.storeKey, GARANTI.provisionPassword, GARANTI.refundPassword]) {
      expect(JSON.stringify(st)).not.toContain(secret);
      expect(stored).not.toContain(secret);
    }

    // A forged "approved" post: the bank is asked instead, and it knows nothing.
    const forged = await back(
      'garanti',
      id,
      garantiResult(id, '00', 'Approved', 'forged-key'),
    ).expect(303);
    expect(forged.headers.location).toMatch(new RegExp(`/odeme/${id}$`));
    expect(xmlCalls.some((x) => x.includes('<Type>orderinq</Type>'))).toBe(true);
    expect((await payment(id)).status).toBe('pending');
    // Back from the bank: the page never sends the guest there again.
    expect((await status(id)).body.form).toBeNull();

    // A signed approval for another order does not count either.
    await back('garanti', id, garantiResult(randomUUID(), '00', 'Approved')).expect(303);
    expect((await payment(id)).status).toBe('pending');

    await back('garanti', id, garantiResult(id, '00', 'Approved')).expect(303);
    expect(await payment(id)).toMatchObject({
      status: 'succeeded',
      provider: 'garanti',
      providerPaymentId: id.replaceAll('-', ''),
    });
    expect(await check(g.checkId)).toMatchObject({ paidMinor: 60000, status: 'paid' });
    await back('garanti', id, garantiResult(id, '00', 'Approved')).expect(303);
    expect((await check(g.checkId)).paidMinor).toBe(60000);
  });

  it('Garanti: a signed decline fails; an unknown outcome is settled by the bank', async () => {
    await use('garanti', GARANTI);
    const g = await order(1, 2);
    const declined = (await start(1, g, 30000).expect(201)).body.paymentId as string;
    await back('garanti', declined, garantiResult(declined, '51', 'Declined')).expect(303);
    expect(await payment(declined)).toMatchObject({
      status: 'failed',
      failureReason: 'Kart limiti yetersiz',
    });

    // The browser never came back, but the bank has the sale: the reconciler books it.
    const lost = (await start(1, g, 30000).expect(201)).body.paymentId as string;
    garantiPaid.set(lost.replaceAll('-', ''), 30000);
    await db.payment.update({
      where: { id: lost },
      data: { createdAt: new Date(Date.now() - 5 * 60_000) },
    });
    await app.get(PaymentsService).reconcile();
    expect((await payment(lost)).status).toBe('succeeded');
    expect((await check(g.checkId)).paidMinor).toBe(30000);
  });

  it('Garanti: refunds use the PROVRFN user, or are refused when it was not given', async () => {
    await use('garanti', GARANTI);
    const g = await order(2);
    const id = (await start(2, g, 30000).expect(201)).body.paymentId as string;
    await back('garanti', id, garantiResult(id, '00', 'Approved')).expect(303);
    const refund = (amountMinor: number) =>
      request(server)
        .post(`${API}/payments/${id}/refunds`)
        .set(as('a.owner'))
        .send({ idempotencyKey: randomUUID(), amountMinor, reason: 'Test iadesi' });
    await refund(10000).expect((r) => expect([200, 201]).toContain(r.status));
    const sent = xmlCalls.find((x) => x.includes('<Type>refund</Type>'))!;
    expect(tag(sent, 'ProvUserID')).toBe('PROVRFN');
    expect(tag(sent, 'Amount')).toBe('10000');
    expect(await payment(id)).toMatchObject({ refundedMinor: 10000, status: 'partially_refunded' });

    await saveKeys({
      provider: 'garanti',
      isSandbox: false,
      credentials: { ...GARANTI, refundPassword: '' },
    }).expect(200);
    const refused = await refund(10000).expect(422);
    expect(refused.body.message).toContain('PROVRFN');
    expect((await payment(id)).refundedMinor).toBe(10000);
  });

  // --- Sipay -------------------------------------------------------------------------------

  it('Sipay: wrong keys never go live; the hosted page is opened with a bearer token', async () => {
    await saveKeys({
      provider: 'sipay',
      isSandbox: false,
      credentials: { ...SIPAY, appSecret: 'yanlis-secret' },
    }).expect(200);
    const refused = await setStatus('sipay', 'active').expect(422);
    expect(refused.body.message).toContain('Invalid credentials');
    await use('sipay', SIPAY);
    const g = await order(3, 2);
    const s = await start(3, g, 60000).expect(201);
    const id = s.body.paymentId as string;
    expect(s.body).toMatchObject({ kind: 'redirect' });
    expect(s.body.url).toBe(`https://provisioning.sipay.com.tr/ccpayment/makepayment/VP${id}`);
    const link = sipayCalls.findLast((c) => c.path === '/ccpayment/purchase/link')!;
    const item = (link.body as unknown as Record<string, unknown>[])[0]!;
    const invoice = JSON.parse(String(item.invoice)) as Record<string, unknown>;
    expect(invoice).toMatchObject({
      invoice_id: id,
      total: '600.00',
      return_url: `https://api.test.cosmospos.local/api/v1/public/payments/sipay/return/${id}`,
    });
    expect(item.merchant_key).toBe(SIPAY.merchantKey);
  });

  it('Sipay: the browser’s word is ignored; checkstatus decides, with the exact amount', async () => {
    await use('sipay', SIPAY);
    const g = await order(3, 2);
    const id = (await start(3, g, 30000).expect(201)).body.paymentId as string;
    sipayStatus = () => ({ status_code: 69, transaction_status: 'Pending' });
    await back('sipay', id, { payment_status: '1', invoice_id: id }).expect(303);
    expect((await payment(id)).status).toBe('pending');

    sipayStatus = (inv) => ({
      status_code: 100,
      transaction_status: 'Completed',
      invoice_id: inv,
      order_id: `SP-${inv}`,
      product_price: '300.00',
      currency_code: 'TRY',
    });
    await request(server).get(`${API}/public/payments/sipay/return/${id}`).expect(303);
    expect(await payment(id)).toMatchObject({
      status: 'succeeded',
      providerPaymentId: `SP-${id}`,
    });

    const other = (await start(3, g, 30000).expect(201)).body.paymentId as string;
    sipayStatus = (inv) => ({
      status_code: 100,
      transaction_status: 'Completed',
      invoice_id: inv,
      order_id: `SP-${inv}`,
      product_price: '1.00',
    });
    await back('sipay', other).expect(303);
    expect(await payment(other)).toMatchObject({
      status: 'failed',
      failureReason: 'Kuruluşun bildirdiği tutar uyuşmuyor.',
    });

    await request(server)
      .post(`${API}/payments/${id}/refunds`)
      .set(as('a.owner'))
      .send({ idempotencyKey: randomUUID(), amountMinor: 5000, reason: 'Test iadesi' })
      .expect((r) => expect([200, 201]).toContain(r.status));
    const sent = sipayCalls.find((c) => c.path === '/ccpayment/api/refund')!.body;
    expect(sent).toMatchObject({ invoice_id: id, amount: '50.00' });
    expect(await payment(id)).toMatchObject({ refundedMinor: 5000, status: 'partially_refunded' });
  });

  it('only listed providers have a return route', async () => {
    await back('nestpay', randomUUID()).expect(400);
    await back('paytr', randomUUID()).expect(400);
  });
});
