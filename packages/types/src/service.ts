import type { TableStatus } from './enums';
import type { PublicMenu } from './tables';

/** Branch menu for staff taking orders: same shape as the QR menu, no table. */
export type StaffMenu = Omit<PublicMenu, 'table'>;

/** pay_card: bring the card terminal to the table; pay_cash: the guest pays in cash. */
export type WaiterCallReason = 'waiter' | 'bill' | 'pay_card' | 'pay_cash' | 'other';
export type WaiterCallStatus = 'open' | 'acknowledged' | 'resolved' | 'cancelled';
export type DeliveryStatus = 'ready' | 'picked_up' | 'served';

export interface ServiceTable {
  id: string;
  number: number;
  name: string | null;
  capacity: number;
  area: { id: string; name: string } | null;
  status: TableStatus;
  /** Open session start, null when the table is free. */
  openedAt: string | null;
  orderCount: number;
  totalMinor: number;
  readyCount: number;
  openCalls: number;
}

export interface ServiceDeliveryView {
  id: string;
  orderId: string;
  orderNumber: number;
  table: { id: string; number: number; name: string | null } | null;
  name: string;
  quantity: number;
  added: string[];
  removed: string[];
  note: string | null;
  station: string;
  status: DeliveryStatus;
  readyAt: string;
  pickedUpAt: string | null;
  pickedUpBy: string | null;
}

export interface WaiterCallView {
  id: string;
  table: { id: string; number: number; name: string | null };
  reason: WaiterCallReason;
  note: string | null;
  status: WaiterCallStatus;
  createdAt: string;
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
}

export interface ServiceBoard {
  serverTime: string;
  currency: string;
  tables: ServiceTable[];
  deliveries: ServiceDeliveryView[];
  calls: WaiterCallView[];
}

/** What the guest sees after calling a waiter (no staff names). */
export interface GuestCallView {
  id: string;
  reason: WaiterCallReason;
  status: WaiterCallStatus;
  createdAt: string;
}
