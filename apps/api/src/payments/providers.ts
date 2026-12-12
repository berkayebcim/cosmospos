import type { PaymentProviderKey } from '@cosmospos/types';

/** The provider could not be reached or answered nonsense: the outcome is unknown. */
export class ProviderUnreachableError extends Error {}
/** The provider answered and refused the request (wrong keys, invalid data). */
export class ProviderRefusedError extends Error {}

export interface StartInput {
  paymentId: string;
  amountMinor: number;
  currency: string;
  description: string;
  buyer: { name: string; email: string; phone: string; ip: string };
  address: { line: string; city: string };
  /** Browser returns here (iyzico: our API callback, PayTR: the result page). */
  returnUrl: string;
}

export interface StartResult {
  kind: 'redirect' | 'iframe';
  url: string;
  /** Provider handle needed to ask for the result later (iyzico token). */
  reference: string | null;
}

export type ProviderResult =
  | {
      state: 'paid';
      providerPaymentId: string;
      amountMinor: number;
      currency: string;
      /** Our payment id as the provider has it. */
      paymentId: string;
    }
  | { state: 'failed'; reason: string }
  | { state: 'pending' };

export type RefundResult =
  { state: 'succeeded'; reference: string | null } | { state: 'failed'; reason: string };

/**
 * One payment provider. Adapters hold no state and never see card data: the guest
 * types the card on the provider's own page or frame.
 */
export interface PaymentProvider {
  key: PaymentProviderKey;
  start(
    credentials: Record<string, string>,
    sandbox: boolean,
    input: StartInput,
  ): Promise<StartResult>;
  /** Authoritative result, asked server to server. */
  query(
    credentials: Record<string, string>,
    sandbox: boolean,
    input: { paymentId: string; reference: string | null },
  ): Promise<ProviderResult>;
  refund(
    credentials: Record<string, string>,
    sandbox: boolean,
    input: {
      paymentId: string;
      providerPaymentId: string;
      amountMinor: number;
      currency: string;
      full: boolean;
      ip: string;
      refundId: string;
    },
  ): Promise<RefundResult>;
}

/** Overridden only by tests (local fake servers); never configurable at run time. */
export const PAYMENT_ENDPOINTS = {
  iyzico: 'https://api.iyzipay.com',
  iyzicoSandbox: 'https://sandbox-api.iyzipay.com',
  paytr: 'https://www.paytr.com',
};

const TIMEOUT_MS = 15_000;

export async function postToProvider(
  url: string,
  init: { headers: Record<string, string>; body: string },
): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new ProviderUnreachableError(`Ödeme kuruluşuna ulaşılamadı (${(err as Error).name}).`);
  }
  try {
    const body: unknown = await res.json();
    if (body && typeof body === 'object' && !Array.isArray(body)) {
      return body as Record<string, unknown>;
    }
  } catch {
    // handled below
  }
  throw new ProviderUnreachableError(`Ödeme kuruluşu beklenmeyen yanıt verdi (${res.status}).`);
}

/** 12345 → "123.45" */
export const toDecimal = (minor: number): string =>
  `${Math.floor(minor / 100)}.${String(minor % 100).padStart(2, '0')}`;

/** "123.45" / 123.4 → minor units; NaN when it is not a plain amount. */
export function toMinor(value: unknown): number {
  const text = typeof value === 'number' ? String(value) : value;
  if (typeof text !== 'string' || !/^\d+(\.\d{1,8})?$/.test(text.trim())) return NaN;
  return Math.round(Number(text) * 100);
}

export const str = (v: unknown): string =>
  typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';
