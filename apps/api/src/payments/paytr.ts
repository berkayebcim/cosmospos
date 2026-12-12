import { createHmac, timingSafeEqual } from 'node:crypto';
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
 * PayTR iFrame API (https://dev.paytr.com): the guest pays inside PayTR's frame and PayTR
 * posts the result to the notification URL set in the merchant panel ("Bildirim URL").
 * The status query is used when that notification never arrives.
 */
const hmac = (c: Record<string, string>, text: string) =>
  createHmac('sha256', c.merchantKey!).update(text).digest('base64');

/** merchant_oid must be alphanumeric: the payment id without dashes. */
export const paytrOid = (paymentId: string) => paymentId.replaceAll('-', '');
export function paymentIdFromOid(oid: string): string | null {
  const m = /^([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})$/.exec(oid);
  return m ? m.slice(1).join('-') : null;
}

export function paytrCallbackValid(
  c: Record<string, string>,
  body: Record<string, unknown>,
): boolean {
  const expected = Buffer.from(
    hmac(c, str(body.merchant_oid) + c.merchantSalt! + str(body.status) + str(body.total_amount)),
  );
  const given = Buffer.from(str(body.hash));
  return given.length === expected.length && timingSafeEqual(given, expected);
}

const form = (path: string, fields: Record<string, string>) =>
  postToProvider(PAYMENT_ENDPOINTS.paytr + path, {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString(),
  });

export const paytr: PaymentProvider = {
  key: 'paytr',

  async start(c, sandbox, i) {
    const f: Record<string, string> = {
      merchant_id: c.merchantId!,
      user_ip: i.buyer.ip,
      merchant_oid: paytrOid(i.paymentId),
      email: i.buyer.email,
      payment_amount: String(i.amountMinor),
      user_basket: Buffer.from(
        JSON.stringify([[i.description, toDecimal(i.amountMinor), 1]]),
      ).toString('base64'),
      no_installment: '1',
      max_installment: '0',
      currency: i.currency === 'TRY' ? 'TL' : i.currency,
      test_mode: sandbox ? '1' : '0',
    };
    const r = await form('/odeme/api/get-token', {
      ...f,
      paytr_token: hmac(
        c,
        f.merchant_id! +
          f.user_ip +
          f.merchant_oid +
          f.email +
          f.payment_amount +
          f.user_basket +
          f.no_installment +
          f.max_installment +
          f.currency +
          f.test_mode +
          c.merchantSalt,
      ),
      user_name: i.buyer.name.slice(0, 60),
      user_address: i.address.line.slice(0, 400),
      user_phone: `0${i.buyer.phone}`,
      merchant_ok_url: i.returnUrl,
      merchant_fail_url: i.returnUrl,
      debug_on: sandbox ? '1' : '0',
      timeout_limit: '30',
      lang: 'tr',
    });
    const token = str(r.token);
    if (r.status !== 'success' || !/^[A-Za-z0-9]+$/.test(token)) {
      throw new ProviderRefusedError(
        `PayTR: ${(str(r.reason) || 'istek reddedildi').slice(0, 250)}`,
      );
    }
    return {
      kind: 'iframe',
      url: `${PAYMENT_ENDPOINTS.paytr}/odeme/guvenli/${token}`,
      reference: token,
    };
  },

  async query(c, _sandbox, { paymentId }) {
    const oid = paytrOid(paymentId);
    const r = await form('/odeme/durum-sorgu', {
      merchant_id: c.merchantId!,
      merchant_oid: oid,
      paytr_token: hmac(c, c.merchantId! + oid + c.merchantSalt!),
    });
    // "error" also means "no completed payment yet": never treated as a failure.
    if (r.status !== 'success') return { state: 'pending' };
    const currency = str(r.currency);
    return {
      state: 'paid',
      providerPaymentId: oid,
      amountMinor: toMinor(r.payment_amount),
      currency: currency === 'TL' || currency === '' ? 'TRY' : currency,
      paymentId,
    };
  },

  async refund(c, _sandbox, i) {
    const oid = paytrOid(i.paymentId);
    const amount = toDecimal(i.amountMinor);
    const r = await form('/odeme/iade', {
      merchant_id: c.merchantId!,
      merchant_oid: oid,
      return_amount: amount,
      paytr_token: hmac(c, c.merchantId! + oid + amount + c.merchantSalt!),
      reference_no: paytrOid(i.refundId),
    });
    return r.status === 'success'
      ? { state: 'succeeded', reference: str(r.reference_no) || null }
      : { state: 'failed', reason: (str(r.err_msg) || 'PayTR iadeyi reddetti').slice(0, 250) };
  },
};
