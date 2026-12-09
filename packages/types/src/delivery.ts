import type { OrderStatus } from './enums';
import type { DeliveryProvider } from './orders';

export type DeliveryChannelStatus = 'pending' | 'active' | 'disabled' | 'error';
export type DeliveryOutboxStatus = 'waiting_adapter' | 'pending' | 'sent' | 'failed';

export interface DeliveryChannelView {
  id: string;
  branch: { id: string; name: string };
  provider: DeliveryProvider;
  externalStoreId: string;
  status: DeliveryChannelStatus;
  autoAccept: boolean;
  commissionBps: number;
  hasCredentials: boolean;
  /** Path of the signed CosmosPos webhook for this channel (relative to the API base). */
  webhookPath: string;
  /** Whether an official adapter for the platform's own API is installed. */
  officialAdapter: boolean;
  mappedProducts: number;
  lastOrderAt: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
  createdAt: string;
}

/** Returned once when a channel is created or its secret rotated. */
export interface DeliveryChannelSecret {
  channel: DeliveryChannelView;
  webhookSecret: string;
}

export interface DeliveryMappingRow {
  externalCode: string;
  product: { id: string; name: string };
  variant: { id: string; name: string } | null;
}

export interface DeliveryInfo {
  customerName: string | null;
  phone: string | null;
  address: string | null;
  /** 'platform' = the platform's courier, 'restaurant' = own courier. */
  courier: 'platform' | 'restaurant' | null;
  paymentNote: string | null;
}

export interface DeliveryBoardOrder {
  id: string;
  orderNumber: number;
  provider: DeliveryProvider;
  channelId: string;
  externalOrderId: string;
  status: OrderStatus;
  totalMinor: number;
  externalTotalMinor: number | null;
  customerNote: string | null;
  delivery: DeliveryInfo | null;
  items: { name: string; quantity: number; variant: string | null; status: string }[];
  createdAt: string;
  acceptedAt: string | null;
  readyAt: string | null;
  /** Status updates not yet delivered to the platform. */
  pendingSync: { action: string; status: DeliveryOutboxStatus }[];
}

export interface DeliveryBoard {
  channels: DeliveryChannelView[];
  orders: DeliveryBoardOrder[];
  /** Completed / cancelled in the last 24 hours. */
  recent: DeliveryBoardOrder[];
}
