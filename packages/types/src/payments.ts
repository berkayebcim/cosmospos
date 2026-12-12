import type { PaymentStatusView } from './pos';

export type PaymentProviderKey = 'iyzico' | 'paytr';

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
  /** Notification URL to enter in the provider's own merchant panel. */
  notificationUrls: Record<PaymentProviderKey, string>;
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
  kind: 'redirect' | 'iframe';
  url: string;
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
  failureReason: string | null;
}
