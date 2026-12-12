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
 * Trendyol Go / Uber Eats "Yemek" API (https://developers.tgoapps.com). Orders are polled;
 * statuses: Created → picked (accepted) → invoiced (ready) → shipped → delivered.
 */
const LOOKBACK_MS = 6 * 3600_000;
const PAGE = 50;

const REASONS = [
  { id: '621', label: 'Ürün kalmadı (tedarik sorunu)' },
  { id: '622', label: 'Restoran kapalı' },
  { id: '623', label: 'Sipariş hazırlanamıyor' },
  { id: '627', label: 'Siparişte karışıklık var' },
];

function call(a: ChannelAccess, method: 'GET' | 'PUT', path: string, body?: object) {
  const c = a.credentials;
  return platformRequest(
    'Trendyol Yemek',
    method,
    DELIVERY_ENDPOINTS.trendyol + path,
    {
      Authorization: `Basic ${Buffer.from(`${c.apiKey}:${c.apiSecret}`).toString('base64')}`,
      'User-Agent': `${c.supplierId} - CosmosPos`,
      'x-agentname': 'CosmosPos',
      'x-executor-user': c.executorUser!,
    },
    body,
  );
}

const orderPath = (a: ChannelAccess) =>
  `/integrator/order/meal/suppliers/${encodeURIComponent(a.credentials.supplierId!)}/packages`;

/** Menu choices of a line ("Coca-Cola, Patates; çıkar: soğan") for the kitchen note. */
function choices(line: Json): string {
  const names = (v: unknown) => list(v).map((x) => text(x.name));
  const deep = (v: unknown): string[] =>
    list(v).flatMap((m) => [text(m.name), ...deep(m.modifierProducts)]);
  const removed = [
    ...names(line.removedIngredients),
    ...list(line.modifierProducts).flatMap((m) => names(m.removedIngredients)),
  ].filter(Boolean);
  return [
    [...deep(line.modifierProducts), ...names(line.extraIngredients)].filter(Boolean).join(', '),
    removed.length ? `çıkar: ${removed.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join('; ');
}

export function trendyolOrder(p: Json): PlatformOrder {
  const customer = obj(p.customer);
  const address = obj(p.address);
  const payment = obj(p.payment);
  const onDelivery = text(obj(payment.onDelivery).paymentType).toUpperCase();
  const pickup = p.storePickupSelected === true;
  const ownCourier = !pickup && text(p.deliveryType) !== 'GO';
  const lines = list(p.lines).map((l) => {
    const items = list(l.items).filter((i) => i.isCancelled !== true);
    return { line: l, items };
  });
  return {
    event: 'order.created',
    externalOrderId: text(p.id),
    items: lines
      .filter((l) => l.items.length > 0)
      .map(({ line, items }) => ({
        externalCode: text(line.productId),
        quantity: Math.min(99, items.length),
        note: clip(choices(line), 280),
      })),
    note: clip(text(p.customerNote), 500),
    totalMinor: minor(p.totalPrice),
    delivery: {
      customerName: clip(`${text(customer.firstName)} ${text(customer.lastName)}`.trim(), 120),
      phone: clip(text(p.callCenterPhone) || text(address.phone), 40),
      address: pickup
        ? 'Gel-al'
        : clip(
            [
              address.address1,
              address.address2,
              address.neighborhood,
              address.apartmentNumber && `Bina ${text(address.apartmentNumber)}`,
              address.floor && `Kat ${text(address.floor)}`,
              address.doorNumber && `Daire ${text(address.doorNumber)}`,
              address.district,
              address.city,
              address.addressDescription,
            ]
              .map(text)
              .filter(Boolean)
              .join(', '),
            500,
          ),
      courier: pickup ? null : ownCourier ? 'restaurant' : 'platform',
      paymentNote: null,
      displayCode: clip(text(p.orderCode) || text(p.orderNumber), 40),
      paymentType:
        text(payment.paymentType) !== 'PAY_WITH_ON_DELIVERY'
          ? 'prepaid'
          : onDelivery === 'CASH'
            ? 'cash'
            : onDelivery === 'CARD'
              ? 'card'
              : 'on_delivery',
      platform: {
        ownCourier,
        pickup,
        itemIds: lines.flatMap((l) => l.items.map((i) => text(i.packageItemId))).filter(Boolean),
      },
    },
  };
}

export const trendyol: DeliveryAdapter = {
  async test(a) {
    const r = obj(
      await call(
        a,
        'GET',
        `/integrator/store/meal/suppliers/${encodeURIComponent(a.credentials.supplierId!)}/stores`,
      ),
    );
    const stores = list(r.restaurants ?? r.content ?? r.stores);
    if (stores.length && !stores.some((s) => text(s.id) === a.externalStoreId)) {
      throw new PlatformError(
        `Anahtarlar çalışıyor ama bu hesapta ${a.externalStoreId} numaralı restoran yok.`,
        true,
      );
    }
  },

  async poll(a) {
    const orders: PlatformOrder[] = [];
    const cancelled: string[] = [];
    const since = Date.now() - LOOKBACK_MS;
    for (let page = 0; page < 10; page++) {
      const q = new URLSearchParams({
        storeId: a.externalStoreId,
        packageStatuses: 'Created,Cancelled,UnSupplied',
        packageModificationStartDate: String(since),
        packageModificationEndDate: String(Date.now()),
        page: String(page),
        size: String(PAGE),
      });
      const r = obj(await call(a, 'GET', `${orderPath(a)}?${q.toString()}`));
      for (const p of list(r.content)) {
        if (!text(p.id) || text(p.storeId) !== a.externalStoreId) continue;
        if (text(p.packageStatus) === 'Created') orders.push(trendyolOrder(p));
        else cancelled.push(text(p.id));
      }
      if (page + 1 >= Number(r.totalPages ?? 1)) break;
    }
    return { orders, cancelled };
  },

  async menu(a) {
    const c = encodeURIComponent(a.credentials.supplierId!);
    const s = encodeURIComponent(a.externalStoreId);
    const r = obj(
      await call(a, 'GET', `/integrator/product/meal/suppliers/${c}/stores/${s}/products`),
    );
    return list(r.products)
      .map((p) => ({ code: text(p.id), name: text(p.name) }))
      .filter((p) => p.code);
  },

  rejectOptions: () => Promise.resolve(REASONS),

  async send(a, i) {
    const base = orderPath(a);
    const packageId = i.externalOrderId;
    switch (i.action) {
      case 'accept':
        await call(a, 'PUT', `${base}/picked`, { packageId, preparationTime: i.minutes });
        return;
      case 'ready':
        await call(a, 'PUT', `${base}/invoiced`, { packageId });
        return;
      case 'reject':
        await call(a, 'PUT', `${base}/unsupplied`, {
          packageId,
          itemIdList: i.ref.itemIds ?? [],
          reasonId: Number(i.reasonId ?? '623'),
        });
        return;
      // Trendyol's own courier reports these itself.
      case 'picked_up':
        if (!i.ref.ownCourier && !i.ref.pickup) return;
        await call(a, 'PUT', `${base}/${encodeURIComponent(packageId)}/manual-shipped`);
        return;
      case 'delivered':
        if (!i.ref.ownCourier && !i.ref.pickup) return;
        await call(a, 'PUT', `${base}/${encodeURIComponent(packageId)}/manual-delivered`);
        return;
    }
  },
};
