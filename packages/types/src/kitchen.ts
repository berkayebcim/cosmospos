import type { KitchenTicketStatus, StationType } from './enums';
import type { OrderSource } from './orders';

export interface KitchenStationView {
  id: string;
  name: string;
  type: StationType;
  warnAfterMinutes: number;
  soundEnabled: boolean;
  isActive: boolean;
  sortOrder: number;
}

export interface KitchenItemView {
  /** Kitchen ticket item id. */
  id: string;
  orderItemId: string;
  name: string;
  variantName: string | null;
  quantity: number;
  added: string[];
  removed: string[];
  note: string | null;
  allergenCodes: string[];
  /** Turkish allergen names, same order as the codes. */
  allergenNames: string[];
  status: 'pending' | 'preparing' | 'ready' | 'rejected' | 'cancelled';
}

export interface KitchenTicketView {
  id: string;
  orderId: string;
  orderNumber: number;
  source: OrderSource;
  table: { number: number; name: string | null } | null;
  customerNote: string | null;
  station: { id: string; name: string; type: StationType; warnAfterMinutes: number };
  status: KitchenTicketStatus;
  /** When the guest/waiter placed the order (wait time starts here). */
  placedAt: string;
  acceptedAt: string | null;
  startedAt: string | null;
  readyAt: string | null;
  items: KitchenItemView[];
}

/** QR order waiting for acceptance, shown on the KDS for kitchen staff. */
export interface KitchenPendingOrder {
  orderId: string;
  orderNumber: number;
  table: { number: number; name: string | null } | null;
  customerNote: string | null;
  placedAt: string;
  items: {
    name: string;
    quantity: number;
    added: string[];
    removed: string[];
    note: string | null;
  }[];
}

export interface KitchenBoard {
  serverTime: string;
  stations: KitchenStationView[];
  pending: KitchenPendingOrder[];
  tickets: KitchenTicketView[];
  /** Tickets finished in the last 30 minutes (recall). */
  recent: KitchenTicketView[];
}
