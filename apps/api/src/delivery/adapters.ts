import type { z } from 'zod';
import type { DeliveryInfo, DeliveryProvider } from '@cosmospos/types';
import type { deliveryWebhookOrderSchema } from '@cosmospos/validation';
import { getir } from './getir.js';
import { trendyol } from './trendyol.js';
import { yemeksepeti } from './yemeksepeti.js';

/** Status changes we owe a platform, in the order they can happen. */
export type DeliveryAction = 'accept' | 'reject' | 'ready' | 'picked_up' | 'delivered';

/** What the adapter needs later to talk about the order again (kept in delivery_info.platform). */
export interface PlatformRef {
  /** True when the restaurant's own courier carries the order. */
  ownCourier: boolean;
  /** Scheduled order (Getir uses another endpoint to accept it). */
  scheduled?: boolean;
  /** Customer picks the order up at the restaurant. */
  pickup?: boolean;
  /** Trendyol: ids of every item in the package (needed to cancel it). */
  itemIds?: string[];
  /** Yemeksepeti: order token of the POS middleware. */
  token?: string;
}

export type PlatformOrder = Omit<z.infer<typeof deliveryWebhookOrderSchema>, 'delivery'> & {
  delivery: DeliveryInfo & { platform: PlatformRef };
};

export interface ChannelAccess {
  credentials: Record<string, string>;
  externalStoreId: string;
}

export interface RejectOption {
  id: string;
  label: string;
}

/** `permanent` errors are not retried: repeating the same request cannot succeed. */
export class PlatformError extends Error {
  constructor(
    message: string,
    readonly permanent: boolean,
    readonly status = 0,
  ) {
    super(message);
  }
}

/**
 * Official platform API. Written from each platform's public documentation; live use needs
 * the restaurant's own keys, and the platform's approval of the integration.
 */
export interface DeliveryAdapter {
  /** Throws PlatformError when the keys or the store id do not work. */
  test(access: ChannelAccess): Promise<void>;
  /** New and cancelled orders (platforms we poll). */
  poll?(access: ChannelAccess): Promise<{ orders: PlatformOrder[]; cancelled: string[] }>;
  /** Products on the platform, to help with product mapping. */
  menu?(access: ChannelAccess): Promise<{ code: string; name: string }[]>;
  /** Reasons the platform accepts for refusing an order. */
  rejectOptions(access: ChannelAccess, externalOrderId: string): Promise<RejectOption[]>;
  send(
    access: ChannelAccess,
    input: {
      action: DeliveryAction;
      orderId: string;
      externalOrderId: string;
      ref: PlatformRef;
      /** Preparation time in minutes (accept). */
      minutes: number;
      reason: string | null;
      reasonId: string | null;
    },
  ): Promise<void>;
}

/** Migros Yemek publishes no order API: it stays on the signed webhook and manual entry. */
export const DELIVERY_ADAPTERS: Partial<Record<DeliveryProvider, DeliveryAdapter>> = {
  trendyol,
  getir,
  yemeksepeti,
};
