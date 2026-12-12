import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  PAYMENT_ENDPOINTS,
  postToProvider,
  ProviderRefusedError,
  str,
  toDecimal,
  toMinor,
  type PaymentProvider,
} from './providers.js';

/**
 * iyzico Checkout Form (https://docs.iyzico.com): the guest pays on iyzico's hosted page,
 * the browser comes back to our callback with a token and the result is read server to
 * server from the "detail" endpoint. Requests are signed with IYZWSv2.
 */
const INITIALIZE = '/payment/iyzipos/checkoutform/initialize/auth/ecom';
const DETAIL = '/payment/iyzipos/checkoutform/auth/ecom/detail';
const REFUND = '/v2/payment/refund';
const CANCEL = '/payment/cancel';
/** "Refund on the day of payment is not possible": the whole payment is cancelled instead. */
const SAME_DAY_REFUND = '10223';

export function iyzicoHeaders(
  credentials: Record<string, string>,
  path: string,
  body: string,
  random = `${Date.now()}${randomBytes(6).toString('hex')}`,
) {
  const signature = createHmac('sha256', credentials.secretKey!)
    .update(random + path + body)
    .digest('hex');
  const auth = `apiKey:${credentials.apiKey}&randomKey:${random}&signature:${signature}`;
  return {
    Authorization: `IYZWSv2 ${Buffer.from(auth).toString('base64')}`,
    'x-iyzi-rnd': random,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
}

/** X-IYZ-SIGNATURE-V3 of a checkout form notification. */
export function iyzicoWebhookValid(
  secretKey: string,
  body: Record<string, unknown>,
  signature: string | undefined,
): boolean {
  const expected = createHmac('sha256', secretKey)
    .update(
      secretKey +
        str(body.iyziEventType) +
        str(body.iyziPaymentId) +
        str(body.token) +
        str(body.paymentConversationId) +
        str(body.status),
    )
    .digest();
  const given = Buffer.from(signature ?? '', 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

async function call(
  credentials: Record<string, string>,
  sandbox: boolean,
  path: string,
  payload: object,
) {
  const body = JSON.stringify(payload);
  const base = sandbox ? PAYMENT_ENDPOINTS.iyzicoSandbox : PAYMENT_ENDPOINTS.iyzico;
  return postToProvider(base + path, { headers: iyzicoHeaders(credentials, path, body), body });
}

const reasonOf = (r: Record<string, unknown>) =>
  (str(r.errorMessage) || str(r.errorCode) || 'bilinmeyen hata').slice(0, 250);

export const iyzico: PaymentProvider = {
  key: 'iyzico',

  async start(credentials, sandbox, i) {
    const price = toDecimal(i.amountMinor);
    const parts = i.buyer.name.split(/\s+/);
    const surname = parts.pop()!;
    const address = {
      contactName: i.buyer.name,
      city: i.address.city,
      country: 'Turkey',
      address: i.address.line,
    };
    const r = await call(credentials, sandbox, INITIALIZE, {
      locale: 'tr',
      conversationId: i.paymentId,
      price,
      paidPrice: price,
      currency: i.currency,
      basketId: i.paymentId,
      paymentGroup: 'PRODUCT',
      callbackUrl: i.returnUrl,
      enabledInstallments: [1],
      buyer: {
        id: i.paymentId,
        name: parts.join(' ') || surname,
        surname,
        // Mandatory field; national ids are not collected from guests. This is the
        // placeholder iyzico's own e-commerce plugin sends in that case.
        identityNumber: '11111111111',
        email: i.buyer.email,
        gsmNumber: `+90${i.buyer.phone}`,
        registrationAddress: i.address.line,
        city: i.address.city,
        country: 'Turkey',
        ip: i.buyer.ip,
      },
      billingAddress: address,
      // Served at the table: nothing is shipped.
      basketItems: [
        {
          id: i.paymentId,
          name: i.description,
          category1: 'Restoran',
          itemType: 'VIRTUAL',
          price,
        },
      ],
    });
    const url = str(r.paymentPageUrl);
    if (r.status !== 'success' || !str(r.token) || !/^https?:\/\//.test(url)) {
      throw new ProviderRefusedError(`iyzico: ${reasonOf(r)}`);
    }
    return { kind: 'redirect', url, reference: str(r.token) };
  },

  async query(credentials, sandbox, { paymentId, reference }) {
    if (!reference) return { state: 'pending' };
    const r = await call(credentials, sandbox, DETAIL, {
      locale: 'tr',
      conversationId: paymentId,
      token: reference,
    });
    const state = str(r.paymentStatus);
    if (r.status === 'success' && state === 'SUCCESS') {
      const fraud = str(r.fraudStatus);
      if (fraud === '-1')
        return { state: 'failed', reason: 'iyzico güvenlik incelemesi reddetti.' };
      if (fraud === '0') return { state: 'pending' }; // under review
      return {
        state: 'paid',
        providerPaymentId: str(r.paymentId),
        amountMinor: toMinor(r.paidPrice),
        currency: str(r.currency),
        paymentId: str(r.basketId),
      };
    }
    if (state === 'FAILURE') return { state: 'failed', reason: reasonOf(r) };
    // Page not completed yet, 3-D Secure in progress, or an error without a verdict.
    return { state: 'pending' };
  },

  async refund(credentials, sandbox, i) {
    const common = { locale: 'tr', conversationId: i.refundId, ip: i.ip };
    let r = await call(credentials, sandbox, REFUND, {
      ...common,
      paymentId: i.providerPaymentId,
      price: toDecimal(i.amountMinor),
      currency: i.currency,
    });
    if (r.status !== 'success' && str(r.errorCode) === SAME_DAY_REFUND && i.full) {
      r = await call(credentials, sandbox, CANCEL, { ...common, paymentId: i.providerPaymentId });
    }
    return r.status === 'success'
      ? { state: 'succeeded', reference: str(r.paymentId) || null }
      : { state: 'failed', reason: reasonOf(r) };
  },
};
