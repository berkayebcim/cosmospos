import type { PaymentStatusView } from './pos';

/** Providers CosmosPos can take guest card payments through. */
export type PaymentProviderKey = 'iyzico' | 'paytr' | 'sipay' | 'garanti';

export interface PaymentAccountView {
  provider: PaymentProviderKey;
  status: 'pending' | 'active' | 'disabled' | 'error';
  isSandbox: boolean;
  lastError: string | null;
  lastTestedAt: string | null;
  updatedAt: string;
}

export interface PaymentSettingsView {
  accounts: PaymentAccountView[];
  /** Notification URL to enter in the provider's own merchant panel (only where one is needed). */
  notificationUrls: Partial<Record<PaymentProviderKey, string>>;
  /** False while the API address is not HTTPS: providers cannot reach it. */
  publicUrlReady: boolean;
  /** Test keys may only take guest payments in a demo business. */
  isDemo: boolean;
}

/** What a guest at a table may pay online. `enabled: false` hides the button. */
export interface GuestPaymentOptions {
  enabled: boolean;
  provider: PaymentProviderKey | null;
  sandbox: boolean;
  checks: {
    id: string;
    checkNumber: number;
    remainingMinor: number;
    /** The guest's own orders on this check, at most the remaining amount. */
    mineMinor: number;
    currency: string;
  }[];
}

export interface GuestPaymentStarted {
  paymentId: string;
  /** form: the result page posts a signed form to the bank's own payment page. */
  kind: 'redirect' | 'iframe' | 'form';
  url: string;
}

/** A signed form the guest's browser posts to a bank's hosted payment page. */
export interface BankPaymentForm {
  action: string;
  fields: Record<string, string>;
}

/** Public payment result page (the unguessable payment id is the only key). */
export interface GuestPaymentStatus {
  id: string;
  status: PaymentStatusView;
  amountMinor: number;
  currency: string;
  restaurant: string;
  checkNumber: number;
  sandbox: boolean;
  /** PayTR payment frame, only while the payment is pending. */
  frameUrl: string | null;
  /** Bank payment page form, only while the guest has not been there yet. */
  form: BankPaymentForm | null;
  failureReason: string | null;
}
