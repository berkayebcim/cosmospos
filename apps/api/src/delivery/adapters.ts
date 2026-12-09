import type { DeliveryProvider } from '@cosmospos/types';

/**
 * Contract an official platform adapter implements. Each platform (Yemeksepeti /
 * Delivery Hero POS plugin, GetirFood API, Trendyol Yemek API, Migros Yemek) issues
 * its API documentation and credentials only to approved integration partners, so no
 * adapter is installed until Galaxy's Code has that access. Until then orders arrive
 * through the signed CosmosPos webhook (from an integrator) or are keyed in by staff,
 * and status updates wait in delivery_outbox as `waiting_adapter`.
 */
export interface DeliveryAdapter {
  provider: DeliveryProvider;
  /** Push a status change (accept / reject / picked_up) to the platform. */
  sendStatus(input: {
    credentials: Record<string, string>;
    externalStoreId: string;
    externalOrderId: string;
    action: string;
  }): Promise<void>;
}

/** Installed official adapters. Intentionally empty: no guessed or unofficial API calls. */
export const DELIVERY_ADAPTERS: Partial<Record<DeliveryProvider, DeliveryAdapter>> = {};
