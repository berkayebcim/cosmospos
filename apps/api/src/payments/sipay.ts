import { createHmac } from 'node:crypto';
import {
  PAYMENT_ENDPOINTS,
  postToProvider,
  ProviderRefusedError,
  ProviderUnreachableError,
  str,
  toDecimal,
  toMinor,
  type PaymentProvider,
  type ProviderResult,
} from './providers.js';

/**
 * Sipay hosted payment page ("purchase link"): the guest types the card on Sipay's page.
 * Follows apidocs.sipay.com.tr (token, purchase/link, checkstatus, refund, Hash v2).
 * The browser's return is never trusted: the outcome is always read with checkstatus.
 */

const base = (sandbox: boolean) =>
  `${sandbox ? PAYMENT_ENDPOINTS.sipaySandbox : PAYMENT_ENDPOINTS.sipay}/ccpayment`;

/** Hash v2: lowercase hex HMAC-SHA256 of the pipe-joined values, keyed with app_secret. */
export const sipayHash = (appSecret: string, values: string[]) =>
  createHmac('sha256', appSecret).update(values.join('|'), 'utf8').digest('hex');

const JSON_HEADERS = { 'content-type': 'application/json', accept: 'application/json' };

async function token(c: Record<string, string>, sandbox: boolean): Promise<string> {
  const r = await postToProvider(`${base(sandbox)}/api/token`, {
    headers: JSON_HEADERS,
    body: JSON.stringify({ app_id: c.appId, app_secret: c.appSecret, app_lang: 'tr' }),
  });
  const data = r.data as Record<string, unknown> | undefined;
  const t = str(data?.token);
  if (Number(r.status_code) !== 100 || !t) {
    throw new ProviderRefusedError(
      `Sipay: ${str(r.status_description) || str(r.message) || 'anahtarlar kabul edilmedi'}`,
    );
  }
  return t;
}

async function call(
  c: Record<string, string>,
  sandbox: boolean,
  path: string,
  body: unknown,
): Promise<Record<string, unknown>> {
  const bearer = await token(c, sandbox);
  return postToProvider(`${base(sandbox)}${path}`, {
    headers: { ...JSON_HEADERS, authorization: `Bearer ${bearer}` },
    body: JSON.stringify(body),
  });
}

function splitName(full: string): { name: string; surname: string } {
  const parts = full.trim().split(/\s+/);
  const surname = parts.length > 1 ? parts.pop()! : '-';
  return { name: parts.join(' ') || '-', surname };
}

export const sipay: PaymentProvider = {
  key: 'sipay',

  async start(c, sandbox, input) {
    const total = toDecimal(input.amountMinor);
    const { name, surname } = splitName(input.buyer.name);
    const bill = {
      bill_address1: input.address.line.slice(0, 100),
      bill_city: input.address.city.slice(0, 50),
      bill_country: 'Türkiye',
      bill_email: input.buyer.email,
      bill_phone: input.buyer.phone,
    };
    const invoice = {
      invoice_id: input.paymentId,
      invoice_description: input.description,
      total,
      return_url: input.returnUrl,
      cancel_url: input.returnUrl,
      items: [{ name: input.description, price: total, quantity: 1, description: '' }],
      ...bill,
      response_method: 'POST',
    };
    const r = await call(c, sandbox, '/purchase/link', [
      {
        merchant_key: c.merchantKey,
        invoice: JSON.stringify(invoice),
        currency_code: input.currency,
        name,
        surname,
        ...bill,
        max_installment: 1,
        order_type: 0,
        app_lang: 'tr',
      },
    ]);
    const link = str(r.link);
    if (Number(r.status_code) !== 100 || !/^https:\/\//.test(link)) {
      throw new ProviderRefusedError(
        `Sipay: ${str(r.status_description) || str(r.message) || 'ödeme sayfası açılamadı'}`,
      );
    }
    return { kind: 'redirect', url: link, reference: str(r.order_id) || null };
  },

  async query(c, sandbox, input): Promise<ProviderResult> {
    const r = await call(c, sandbox, '/api/checkstatus', {
      merchant_key: c.merchantKey,
      invoice_id: input.paymentId,
      include_pending_status: true,
      hash_key: sipayHash(c.appSecret!, [input.paymentId, c.merchantKey!]),
      app_lang: 'tr',
    });
    const code = Number(r.status_code);
    const state = str(r.transaction_status);
    if (code === 68) throw new ProviderRefusedError('Sipay: hash anahtarı kabul edilmedi.');
    if (code === 100 && state === 'Completed') {
      const amount = toMinor(r.product_price ?? r.transaction_amount);
      return {
        state: 'paid',
        providerPaymentId: str(r.order_id) || str(r.transaction_id) || input.paymentId,
        amountMinor: amount,
        currency: str(r.currency_code) || input.currency,
        paymentId: str(r.invoice_id) || input.paymentId,
      };
    }
    if (code === 100 && state === 'Failed') {
      return {
        state: 'failed',
        reason: str(r.reason) || str(r.message) || 'Sipay ödemeyi onaylamadı.',
      };
    }
    // 69 pending, 32 not created yet (the guest never paid): keep asking until it expires.
    if (code === 69 || code === 32 || state === 'Pending') return { state: 'pending' };
    if (!Number.isFinite(code))
      throw new ProviderUnreachableError('Sipay beklenmeyen yanıt verdi.');
    return { state: 'pending' };
  },

  async refund(c, sandbox, input) {
    const amount = toDecimal(input.amountMinor);
    const r = await call(c, sandbox, '/api/refund', {
      invoice_id: input.paymentId,
      amount,
      app_id: c.appId,
      app_secret: c.appSecret,
      merchant_key: c.merchantKey,
      hash_key: sipayHash(c.appSecret!, [amount, input.paymentId, c.merchantKey!]),
      refund_transaction_id: input.refundId,
      app_lang: 'tr',
    });
    return Number(r.status_code) === 100
      ? { state: 'succeeded', reference: str(r.ref_no) || str(r.ref_number) || null }
      : {
          state: 'failed',
          reason: str(r.status_description) || str(r.message) || 'Sipay iadeyi reddetti.',
        };
  },
};
