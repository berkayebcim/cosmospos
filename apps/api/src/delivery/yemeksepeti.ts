import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import {
  PlatformError,
  type ChannelAccess,
  type DeliveryAdapter,
  type PlatformOrder,
} from './adapters.js';
import {
  clip,
  DELIVERY_ENDPOINTS,
  list,
  minor,
  obj,
  platformRequest,
  text,
  type Json,
} from './platform-http.js';

/**
 * Yemeksepeti runs on Delivery Hero's POS integration: their middleware posts orders to our
 * plugin endpoints (JWT signed with the shared secret) and we report statuses back to it.
 * https://developers.deliveryhero.com
 */
const REASONS = [
  { id: 'ITEM_UNAVAILABLE', label: 'Ürün kalmadı' },
  { id: 'TOO_BUSY', label: 'Çok yoğunuz' },
  { id: 'CLOSED', label: 'Restoran kapalı' },
  { id: 'NO_COURIER', label: 'Kurye yok' },
  { id: 'OUTSIDE_DELIVERY_AREA', label: 'Teslimat bölgesi dışında' },
  { id: 'TECHNICAL_PROBLEM', label: 'Teknik sorun' },
];

const tokens = new Map<string, { token: string; until: number }>();

function baseUrl(a: ChannelAccess): string {
  const url = (a.credentials.middlewareUrl ?? '').replace(/\/+$/, '');
  // The address comes from the restaurant: never let it point our server anywhere else.
  if (!DELIVERY_ENDPOINTS.yemeksepetiUrl.test(url)) {
    throw new PlatformError(
      'Middleware adresi https://….restaurant-partners.com biçiminde olmalı.',
      true,
    );
  }
  return url;
}

async function login(a: ChannelAccess): Promise<string> {
  const base = baseUrl(a);
  const { username, password } = a.credentials;
  const key = createHash('sha256').update(`${base}|${username}|${password}`).digest('hex');
  const cached = tokens.get(key);
  if (cached && cached.until > Date.now()) return cached.token;
  const r = obj(
    await platformRequest(
      'Yemeksepeti',
      'POST',
      `${base}/v2/login`,
      {},
      new URLSearchParams({
        username: username!,
        password: password!,
        grant_type: 'client_credentials',
      }),
    ),
  );
  const token = text(r.access_token);
  if (!token) throw new PlatformError('Yemeksepeti giriş yanıtı beklenmedik.', false);
  const seconds = Math.min(Number(r.expires_in) || 300, 3600);
  tokens.set(key, { token, until: Date.now() + (seconds - 30) * 1000 });
  return token;
}

async function call(a: ChannelAccess, path: string, body?: object) {
  const token = await login(a);
  return platformRequest(
    'Yemeksepeti',
    'POST',
    baseUrl(a) + path,
    { Authorization: `Bearer ${token}` },
    body,
  );
}

/** HS512 bearer token of the middleware, signed with the shared plugin secret. */
export function pluginTokenValid(secret: string, authorization: string | undefined): boolean {
  const parts = /^Bearer ([\w-]+)\.([\w-]+)\.([\w-]+)$/.exec(authorization ?? '');
  if (!parts || !secret) return false;
  const decode = (s: string): Json => {
    try {
      return obj(JSON.parse(Buffer.from(s, 'base64url').toString('utf8')));
    } catch {
      return {};
    }
  };
  // The algorithm is fixed, whatever the token claims ("none", RS256, …).
  if (decode(parts[1]!).alg !== 'HS512') return false;
  const expected = createHmac('sha512', secret).update(`${parts[1]}.${parts[2]}`).digest();
  const given = Buffer.from(parts[3]!, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return false;
  const claims = decode(parts[2]!);
  const now = Date.now() / 1000;
  if (typeof claims.exp === 'number' && claims.exp < now - 30) return false;
  if (typeof claims.nbf === 'number' && claims.nbf > now + 30) return false;
  return claims.service === 'middleware';
}

function toppings(v: unknown): string[] {
  return list(v).flatMap((t) => {
    const n = Number(t.quantity) > 1 ? `${text(t.quantity)}× ${text(t.name)}` : text(t.name);
    return [n, ...toppings(t.children)];
  });
}

/** Null when the payload does not look like an order. */
export function yemeksepetiOrder(o: Json): PlatformOrder | null {
  const token = text(o.token);
  const products = list(o.products);
  if (!token || products.length === 0 || products.length > 100) return null;
  const customer = obj(o.customer);
  const delivery = obj(o.delivery);
  const address = obj(delivery.address);
  const payment = obj(o.payment);
  const pickup = text(o.expeditionType) === 'pickup';
  const ownCourier = !pickup && !text(delivery.riderPickupTime);
  const type = text(payment.type).toLowerCase();
  const comment = text(obj(o.comments).customerComment);
  return {
    event: 'order.created',
    externalOrderId: token.length <= 120 ? token : createHash('sha256').update(token).digest('hex'),
    items: products.map((p) => {
      const variation = text(obj(p.variation).name);
      const note = [variation, ...toppings(p.selectedToppings)].filter(Boolean).join(', ');
      return {
        externalCode: (text(p.remoteCode) || text(p.id) || '?').slice(0, 120),
        quantity: Math.min(99, Math.max(1, Math.trunc(Number(p.quantity) || 1))),
        note: clip([note, text(p.comment)].filter(Boolean).join('; '), 280),
      };
    }),
    note: clip(`${o.test === true ? 'TEST SİPARİŞİ. ' : ''}${comment}`.trim(), 500),
    totalMinor: minor(obj(o.price).grandTotal),
    delivery: {
      customerName: clip(`${text(customer.firstName)} ${text(customer.lastName)}`.trim(), 120),
      phone: clip(text(customer.mobilePhone), 40),
      address: pickup
        ? 'Gel-al'
        : clip(
            [
              address.street,
              address.number,
              address.building,
              address.floor && `Kat ${text(address.floor)}`,
              address.flatNumber && `Daire ${text(address.flatNumber)}`,
              address.city,
              address.deliveryInstructions,
            ]
              .map(text)
              .filter(Boolean)
              .join(', '),
            500,
          ),
      courier: pickup ? null : ownCourier ? 'restaurant' : 'platform',
      paymentNote: clip(text(payment.type), 120),
      displayCode: clip(text(o.shortCode) || text(o.code), 40),
      paymentType:
        text(payment.status) === 'paid'
          ? 'prepaid'
          : /cash|nakit/.test(type)
            ? 'cash'
            : /card|kart|credit/.test(type)
              ? 'card'
              : 'on_delivery',
      platform: { ownCourier, pickup, token },
    },
  };
}

export const yemeksepeti: DeliveryAdapter = {
  async test(a) {
    await login(a);
  },

  rejectOptions: () => Promise.resolve(REASONS),

  async send(a, i) {
    const token = encodeURIComponent(i.ref.token ?? i.externalOrderId);
    const status = (body: object) => call(a, `/v2/order/status/${token}`, body);
    switch (i.action) {
      case 'accept':
        await status({
          status: 'order_accepted',
          acceptanceTime: new Date(Date.now() + i.minutes * 60_000).toISOString(),
          remoteOrderId: i.orderId,
        });
        return;
      case 'reject':
        await status({
          status: 'order_rejected',
          reason: i.reasonId ?? 'TECHNICAL_PROBLEM',
          message: i.reason ?? '',
        });
        return;
      case 'ready':
        // Only the platform's riders wait for this signal.
        if (!i.ref.ownCourier && !i.ref.pickup)
          await call(a, `/v2/orders/${token}/preparation-completed`);
        return;
      case 'picked_up':
        if (i.ref.ownCourier || i.ref.pickup) await status({ status: 'order_picked_up' });
        return;
      case 'delivered':
        return; // the middleware has no such status
    }
  },
};
