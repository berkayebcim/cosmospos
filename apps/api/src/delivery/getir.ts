import { createHash } from 'node:crypto';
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
 * GetirYemek (GetirFood) external API, swagger 1.5.8. Login returns a token for one
 * restaurant; active and cancelled orders are polled.
 */
const TOKEN_MS = 30 * 60_000;
const tokens = new Map<string, { token: string; at: number }>();

const keyOf = (a: ChannelAccess) =>
  createHash('sha256')
    .update(`${a.credentials.appSecretKey}|${a.credentials.restaurantSecretKey}`)
    .digest('hex');

async function login(a: ChannelAccess): Promise<{ token: string; restaurantId: string }> {
  const r = obj(
    await platformRequest(
      'Getir Yemek',
      'POST',
      `${DELIVERY_ENDPOINTS.getir}/auth/login`,
      {},
      {
        appSecretKey: a.credentials.appSecretKey,
        restaurantSecretKey: a.credentials.restaurantSecretKey,
      },
    ),
  );
  const token = text(r.token);
  if (!token) throw new PlatformError('Getir Yemek giriş yanıtı beklenmedik.', false);
  tokens.set(keyOf(a), { token, at: Date.now() });
  return { token, restaurantId: text(r.restaurantId) };
}

async function call(a: ChannelAccess, method: 'GET' | 'POST', path: string, body?: object) {
  const cached = tokens.get(keyOf(a));
  const fresh = cached && Date.now() - cached.at < TOKEN_MS ? cached.token : null;
  const url = DELIVERY_ENDPOINTS.getir + path;
  try {
    const token = fresh ?? (await login(a)).token;
    return await platformRequest('Getir Yemek', method, url, { token }, body);
  } catch (err) {
    // An old token may have been revoked: sign in again once.
    if (!fresh || !(err instanceof PlatformError) || err.status !== 401) throw err;
    const { token } = await login(a);
    return platformRequest('Getir Yemek', method, url, { token }, body);
  }
}

const tr = (v: unknown) => text(obj(v).tr);

export function getirOrder(o: Json): PlatformOrder {
  const client = obj(o.client);
  const address = obj(client.deliveryAddress);
  // deliveryType 1 = Getir's courier, 2 = the restaurant's courier.
  const ownCourier = Number(o.deliveryType) === 2;
  const payment = tr(o.paymentMethodText);
  return {
    event: 'order.created',
    externalOrderId: text(o.id),
    items: list(o.products).map((p) => {
      const options = obj(obj(p.displayInfo).options).tr;
      const note = [
        Array.isArray(options) ? options.map(text).filter(Boolean).join(', ') : '',
        text(p.note),
      ]
        .filter(Boolean)
        .join('; ');
      return {
        externalCode: text(p.product) || text(p.id),
        quantity: Math.min(99, Math.max(1, Math.trunc(Number(p.count) || 1))),
        note: clip(note, 280),
      };
    }),
    note: clip(text(o.clientNote), 500),
    totalMinor: minor(o.totalDiscountedPrice) ?? minor(o.totalPrice),
    delivery: {
      customerName: clip(text(client.name), 120),
      phone: clip(text(client.clientPhoneNumber) || text(client.contactPhoneNumber), 40),
      address: clip(
        [
          address.address,
          address.aptNo && `Bina ${text(address.aptNo)}`,
          address.floor && `Kat ${text(address.floor)}`,
          address.doorNo && `Daire ${text(address.doorNo)}`,
          address.district,
          address.city,
          address.description,
        ]
          .map(text)
          .filter(Boolean)
          .join(', '),
        500,
      ),
      courier: ownCourier ? 'restaurant' : 'platform',
      paymentNote: clip(payment, 120),
      displayCode: clip(text(o.confirmationId), 40),
      // With Getir's courier the money never passes through the restaurant; otherwise the
      // method is only known by name, so the cashier sees it in paymentNote.
      paymentType: ownCourier
        ? /nakit/i.test(payment)
          ? 'cash'
          : /kart|kapıda|pos/i.test(payment)
            ? 'card'
            : 'prepaid'
        : 'prepaid',
      platform: { ownCourier, scheduled: o.isScheduled === true },
    },
  };
}

export const getir: DeliveryAdapter = {
  async test(a) {
    const { restaurantId } = await login(a);
    if (restaurantId && restaurantId !== a.externalStoreId) {
      throw new PlatformError(
        `Anahtarlar çalışıyor ama ${restaurantId} kodlu restorana ait; mağaza kodunu düzeltin.`,
        true,
      );
    }
  },

  async poll(a) {
    const active = await call(a, 'POST', '/food-orders/active');
    const gone = await call(a, 'POST', '/food-orders/periodic/cancelled');
    return {
      orders: list(active)
        // Already accepted on Getir's own screen: not a new order for us.
        .filter((o) => text(o.id) && !o.verifyDate && !o.scheduleVerifiedDate)
        .map(getirOrder),
      cancelled: list(gone)
        .map((o) => text(o.id))
        .filter(Boolean),
    };
  },

  async menu(a) {
    const r = obj(await call(a, 'GET', '/restaurants/menu'));
    return list(r.productCategories)
      .flatMap((c) => list(c.products))
      .map((p) => ({ code: text(p.id), name: tr(p.name) }))
      .filter((p) => p.code);
  },

  async rejectOptions(a, externalOrderId) {
    const r = await call(
      a,
      'GET',
      `/food-orders/${encodeURIComponent(externalOrderId)}/cancel-options`,
    );
    return list(r)
      .map((o) => ({ id: text(o.id), label: text(o.message) }))
      .filter((o) => o.id);
  },

  async send(a, i) {
    const base = `/food-orders/${encodeURIComponent(i.externalOrderId)}`;
    switch (i.action) {
      case 'accept':
        await call(a, 'POST', `${base}/${i.ref.scheduled ? 'verify-scheduled' : 'verify'}`);
        return;
      case 'ready':
        await call(a, 'POST', `${base}/prepare`);
        return;
      case 'reject': {
        if (!i.reasonId) {
          throw new PlatformError(
            'Getir iptal nedeni seçilmedi; Getir panelinden iptal edin.',
            true,
          );
        }
        await call(a, 'POST', `${base}/cancel`, {
          cancelReasonId: i.reasonId,
          cancelNote: i.reason ?? '',
          productId: '',
        });
        return;
      }
      case 'picked_up':
        if (!i.ref.ownCourier) await call(a, 'POST', `${base}/handover`);
        return;
      case 'delivered':
        if (i.ref.ownCourier) await call(a, 'POST', `${base}/deliver`);
        return;
    }
  },
};
