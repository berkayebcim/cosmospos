import { createHash, timingSafeEqual } from 'node:crypto';
import {
  PAYMENT_ENDPOINTS,
  postFormText,
  ProviderRefusedError,
  ProviderUnreachableError,
  str,
  xmlEscape,
  xmlValue,
  type PaymentProvider,
  type ProviderResult,
  type StartInput,
} from './providers.js';

/**
 * Garanti BBVA virtual POS, common payment page ("Ortak Ödeme Sayfası", 3D_OOS_PAY).
 * The guest types the card on Garanti's own page; we only post a signed order to it.
 *
 * Checked against Garanti's public test terminal (sanalposprovtest.garantibbva.com.tr):
 * the request hash below is accepted (a wrong one is refused), the response hash
 * (Base64 SHA-1 of hashparamsval + store key) verifies, and the XML refund/inquiry hash
 * passes authentication. Source: dev.garantibbva.com.tr common payment and XML pages.
 */

const CURRENCY: Record<string, string> = { TRY: '949', USD: '840', EUR: '978', GBP: '826' };

/** Garanti order ids are at most 32 characters: our payment id without dashes. */
export const garantiOrderId = (paymentId: string) => paymentId.replaceAll('-', '');
export const paymentIdFromGarantiOrder = (oid: string): string | null =>
  /^[0-9a-f]{32}$/.test(oid)
    ? `${oid.slice(0, 8)}-${oid.slice(8, 12)}-${oid.slice(12, 16)}-${oid.slice(16, 20)}-${oid.slice(20)}`
    : null;

const sha = (algo: 'sha1' | 'sha512', text: string) =>
  createHash(algo).update(Buffer.from(text, 'latin1')).digest('hex').toUpperCase();

/** SHA1(password + terminal id padded to 9 digits), as Garanti's samples do. */
const securityData = (password: string, terminalId: string) =>
  sha('sha1', password + terminalId.padStart(9, '0'));

const host = (sandbox: boolean) =>
  sandbox ? PAYMENT_ENDPOINTS.garantiTest : PAYMENT_ENDPOINTS.garanti;

function currencyCode(currency: string): string {
  const code = CURRENCY[currency];
  if (!code) throw new ProviderRefusedError(`Garanti ${currency} para birimini desteklemiyor.`);
  return code;
}

function form(c: Record<string, string>, sandbox: boolean, input: StartInput) {
  const orderId = garantiOrderId(input.paymentId);
  const amount = String(input.amountMinor);
  const currency = currencyCode(input.currency);
  const installments = '';
  const type = 'sales';
  const hash = sha(
    'sha512',
    c.terminalId! +
      orderId +
      amount +
      currency +
      input.returnUrl +
      input.returnUrl +
      type +
      installments +
      c.storeKey! +
      securityData(c.provisionPassword!, c.terminalId!),
  );
  return {
    action: `${host(sandbox)}/servlet/gt3dengine`,
    fields: {
      mode: sandbox ? 'TEST' : 'PROD',
      apiversion: '512',
      secure3dsecuritylevel: '3D_OOS_PAY',
      terminalprovuserid: 'PROVAUT',
      terminaluserid: 'PROVAUT',
      terminalmerchantid: c.merchantId!,
      terminalid: c.terminalId!,
      orderid: orderId,
      successurl: input.returnUrl,
      errorurl: input.returnUrl,
      customeremailaddress: input.buyer.email,
      customeripaddress: input.buyer.ip,
      companyname: input.description.slice(0, 40),
      lang: 'tr',
      txntimestamp: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
      refreshtime: '0',
      secure3dhash: hash,
      txnamount: amount,
      txntype: type,
      txncurrencycode: currency,
      txninstallmentcount: installments,
    },
  };
}

/** Verifies Garanti's signature on the posted result: Base64(SHA1(hashparamsval + store key)). */
export function garantiReturnValid(storeKey: string, body: Record<string, unknown>): boolean {
  const params = str(body.hashparams).split(':').filter(Boolean);
  // The fields we decide on must be among the signed ones.
  if (!['oid', 'procreturncode', 'response'].every((k) => params.includes(k))) return false;
  const joined = params.map((k) => str(body[k])).join('');
  if (joined !== str(body.hashparamsval)) return false;
  const expected = Buffer.from(
    createHash('sha1')
      .update(Buffer.from(joined + storeKey, 'latin1'))
      .digest('base64'),
  );
  const given = Buffer.from(str(body.hash));
  return given.length === expected.length && timingSafeEqual(given, expected);
}

async function xml(
  c: Record<string, string>,
  sandbox: boolean,
  input: {
    user: 'PROVAUT' | 'PROVRFN';
    password: string;
    type: 'orderinq' | 'refund' | 'void';
    orderId: string;
    amountMinor: number;
    currency: string;
    ip: string;
  },
): Promise<string> {
  const amount = String(input.amountMinor);
  const currency = currencyCode(input.currency);
  const hash = sha(
    'sha512',
    input.orderId + c.terminalId! + amount + currency + securityData(input.password, c.terminalId!),
  );
  const body =
    '<?xml version="1.0" encoding="UTF-8"?><GVPSRequest>' +
    `<Mode>${sandbox ? 'TEST' : 'PROD'}</Mode><Version>512</Version>` +
    `<Terminal><ProvUserID>${input.user}</ProvUserID><HashData>${hash}</HashData>` +
    `<UserID>${input.user}</UserID><ID>${xmlEscape(c.terminalId!)}</ID>` +
    `<MerchantID>${xmlEscape(c.merchantId!)}</MerchantID></Terminal>` +
    `<Customer><IPAddress>${xmlEscape(input.ip)}</IPAddress><EmailAddress></EmailAddress></Customer>` +
    `<Order><OrderID>${input.orderId}</OrderID><GroupID></GroupID></Order>` +
    `<Transaction><Type>${input.type}</Type><InstallmentCnt></InstallmentCnt>` +
    `<Amount>${amount}</Amount><CurrencyCode>${currency}</CurrencyCode>` +
    '<CardholderPresentCode>0</CardholderPresentCode><MotoInd>N</MotoInd>' +
    `${input.type === 'orderinq' ? '<ListPageNum>0</ListPageNum>' : ''}` +
    '</Transaction></GVPSRequest>';
  const text = await postFormText(`${host(sandbox)}/VPServlet`, `data=${encodeURIComponent(body)}`);
  if (!text.includes('<GVPSResponse>')) {
    throw new ProviderUnreachableError('Garanti beklenmeyen yanıt verdi.');
  }
  return text;
}

const responseOf = (text: string) => ({
  code: xmlValue(text, ['Transaction', 'Response', 'Code']),
  reason: xmlValue(text, ['Transaction', 'Response', 'ReasonCode']),
  message:
    xmlValue(text, ['Transaction', 'Response', 'ErrorMsg']) ||
    xmlValue(text, ['Transaction', 'Response', 'Message']),
});

/** "Kimlik doğrulama başarısız" and similar: the keys themselves are wrong. */
const AUTH_ERRORS = ['0651', '0652', '0653', '0654'];

export const garanti: PaymentProvider = {
  key: 'garanti',

  start(c, sandbox, input) {
    const f = form(c, sandbox, input);
    return Promise.resolve({
      kind: 'form',
      url: f.action,
      fields: f.fields,
      reference: garantiOrderId(input.paymentId),
    });
  },

  /** Posts a 1 TL order to the payment page and abandons it: no card, no charge. */
  async verify(c, sandbox, input) {
    const f = form(c, sandbox, input);
    const page = await postFormText(f.action, new URLSearchParams(f.fields).toString());
    if (/name="cardnumber"|id="cardnumber"/i.test(page)) {
      // The page accepted the store key; the inquiry checks the provision password too.
      const answer = responseOf(
        await xml(c, sandbox, {
          user: 'PROVAUT',
          password: c.provisionPassword!,
          type: 'orderinq',
          orderId: garantiOrderId(input.paymentId),
          amountMinor: 100,
          currency: 'TRY',
          ip: input.buyer.ip,
        }),
      );
      if (AUTH_ERRORS.includes(answer.reason)) {
        throw new ProviderRefusedError(
          `Garanti: ${answer.message || 'kimlik doğrulama başarısız'}`,
        );
      }
      return;
    }
    const error = /name="errmsg"\s+value\s*="([^"]*)"/i.exec(page)?.[1];
    throw error
      ? new ProviderRefusedError(`Garanti: ${error.replace(/^ErrorId:\s*/, '')}`)
      : new ProviderUnreachableError('Garanti ödeme sayfası beklenmeyen yanıt verdi.');
  },

  readReturn(c, _sandbox, body, ctx): ProviderResult | null {
    if (!garantiReturnValid(c.storeKey!, body)) return null;
    const oid = str(body.oid);
    if (oid !== garantiOrderId(ctx.paymentId)) return null;
    if (str(body.procreturncode) === '00' && str(body.response) === 'Approved') {
      // The amount is not in the signed fields, but it was in our signed order: the bank
      // refuses a page whose amount differs from the hash.
      return {
        state: 'paid',
        providerPaymentId: oid,
        amountMinor: ctx.amountMinor,
        currency: ctx.currency,
        paymentId: ctx.paymentId,
      };
    }
    return {
      state: 'failed',
      reason: str(body.errmsg) || str(body.mderrormessage) || 'Garanti ödemeyi onaylamadı.',
    };
  },

  async query(c, sandbox, input): Promise<ProviderResult> {
    const text = await xml(c, sandbox, {
      user: 'PROVAUT',
      password: c.provisionPassword!,
      type: 'orderinq',
      orderId: garantiOrderId(input.paymentId),
      amountMinor: input.amountMinor,
      currency: input.currency,
      ip: '127.0.0.1',
    });
    const r = responseOf(text);
    if (r.code !== '00') {
      if (AUTH_ERRORS.includes(r.reason)) throw new ProviderRefusedError(`Garanti: ${r.message}`);
      // 0110 "İşlem bulunamadı": the guest has not paid (yet).
      return { state: 'pending' };
    }
    const authAmount = Number(xmlValue(text, ['OrderInqResult', 'AuthAmount']));
    if (!(authAmount > 0)) return { state: 'pending' };
    return {
      state: 'paid',
      providerPaymentId: garantiOrderId(input.paymentId),
      amountMinor: authAmount,
      currency: input.currency,
      paymentId: input.paymentId,
    };
  },

  async refund(c, sandbox, input) {
    if (!c.refundPassword) {
      return {
        state: 'failed',
        reason: 'Garanti iade şifresi (PROVRFN) girilmemiş; iadeyi Garanti panelinden yapın.',
      };
    }
    const r = responseOf(
      await xml(c, sandbox, {
        user: 'PROVRFN',
        password: c.refundPassword,
        type: 'refund',
        orderId: input.providerPaymentId,
        amountMinor: input.amountMinor,
        currency: input.currency,
        ip: input.ip,
      }),
    );
    return r.code === '00'
      ? { state: 'succeeded', reference: input.refundId }
      : { state: 'failed', reason: r.message || `Garanti iadeyi reddetti (${r.reason}).` };
  },
};
