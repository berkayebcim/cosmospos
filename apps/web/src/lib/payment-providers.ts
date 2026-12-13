import type { PaymentProviderKey } from '@cosmospos/types';

/** Display names of the providers guests can pay through. */
export const PAYMENT_PROVIDER_NAMES: Record<PaymentProviderKey, string> = {
  iyzico: 'iyzico',
  paytr: 'PayTR',
  sipay: 'Sipay',
  garanti: 'Garanti BBVA',
};

/** True for a guest's online card payment (refunds go back through the provider). */
export const isCardProvider = (p: string | null): p is PaymentProviderKey =>
  p !== null && Object.hasOwn(PAYMENT_PROVIDER_NAMES, p);
