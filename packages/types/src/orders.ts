import type { OrderPaymentStatus, OrderStatus, StationType } from './enums';

export type OrderSource = 'qr' | 'waiter' | 'pos' | DeliveryProvider;
export type DeliveryProvider = 'yemeksepeti' | 'getir' | 'trendyol' | 'migros';
export type OrderItemStatus =
  | 'pending'
  | 'accepted'
  | 'preparing'
  | 'ready'
  | 'picked_up'
  | 'served'
  | 'rejected'
  | 'cancelled';

export interface OrderItemView {
  id: string;
  productId: string | null;
  productName: string;
  variantName: string | null;
  stationType: StationType;
  quantity: number;
  unitPriceMinor: number;
  modifiersTotalMinor: number;
  lineTotalMinor: number;
  lineTaxMinor: number;
  taxRateBps: number;
  note: string | null;
  allergenCodes: string[];
  modifiers: {
    name: string;
    groupName: string | null;
    action: 'add' | 'remove';
    priceDeltaMinor: number;
  }[];
  status: OrderItemStatus;
}

export interface OrderSummary {
  id: string;
  branchId: string;
  orderNumber: number;
  source: OrderSource;
  status: OrderStatus;
  paymentStatus: OrderPaymentStatus;
  table: { id: string; number: number; name: string | null } | null;
  itemCount: number;
  totalMinor: number;
  currency: string;
  customerNote: string | null;
  createdByName: string | null;
  placedAt: string | null;
  createdAt: string;
}

export interface OrderDetail extends OrderSummary {
  subtotalMinor: number;
  taxMinor: number;
  discountMinor: number;
  checkId: string | null;
  cancelReason: string | null;
  items: OrderItemView[];
  history: {
    id: string;
    fromStatus: string | null;
    toStatus: string;
    actorType: 'user' | 'customer' | 'system' | 'webhook';
    actorName: string | null;
    reason: string | null;
    createdAt: string;
  }[];
}

/** What the guest sees for their own orders at the table. */
export interface GuestOrderView {
  id: string;
  orderNumber: number;
  status: OrderStatus;
  totalMinor: number;
  currency: string;
  createdAt: string;
  items: { name: string; quantity: number; status: OrderItemStatus; lineTotalMinor: number }[];
}
