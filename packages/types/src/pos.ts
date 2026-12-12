import type { OrderItemStatus } from './orders';

export type CheckStatus = 'open' | 'partially_paid' | 'paid' | 'closed' | 'void';
export type PosPaymentMethod = 'cash' | 'card_manual' | 'online' | 'other';
export type PaymentStatusView =
  'pending' | 'succeeded' | 'failed' | 'cancelled' | 'partially_refunded' | 'refunded';

export interface CheckSummary {
  id: string;
  checkNumber: number;
  status: CheckStatus;
  table: { id: string; number: number; name: string | null } | null;
  label: string | null;
  itemCount: number;
  totalMinor: number;
  paidMinor: number;
  remainingMinor: number;
  currency: string;
  openedAt: string;
  closedAt: string | null;
  /** Orders of the check still in the kitchen or not yet served. */
  inProgress: number;
}

export interface CheckLineView {
  id: string;
  orderId: string;
  orderNumber: number;
  name: string;
  quantity: number;
  added: string[];
  removed: string[];
  amountMinor: number;
  taxMinor: number;
  taxRateBps: number;
  isVoided: boolean;
  itemStatus: OrderItemStatus;
}

export interface CheckAdjustmentView {
  id: string;
  type: 'discount' | 'service_charge' | 'discount_reversal';
  /** For a reversal: the discount it cancels. */
  reversesId: string | null;
  amountMinor: number;
  rateBps: number | null;
  reason: string;
  createdBy: string | null;
  createdAt: string;
}

export interface RefundView {
  id: string;
  amountMinor: number;
  reason: string;
  status: 'pending' | 'succeeded' | 'failed';
  requestedBy: string | null;
  createdAt: string;
}

export interface PaymentView {
  id: string;
  method: PosPaymentMethod;
  status: PaymentStatusView;
  /** 'iyzico' | 'paytr' for a guest's card payment, the platform for delivery orders. */
  provider: string | null;
  amountMinor: number;
  tipMinor: number;
  refundedMinor: number;
  tenderedMinor: number | null;
  changeMinor: number | null;
  reference: string | null;
  collectedBy: string | null;
  collectedAt: string | null;
  refunds: RefundView[];
}

export interface TaxLine {
  rateBps: number;
  baseMinor: number;
  taxMinor: number;
}

export interface CheckDetail extends CheckSummary {
  branch: { id: string; name: string };
  restaurant: { name: string };
  subtotalMinor: number;
  discountMinor: number;
  serviceChargeMinor: number;
  taxMinor: number;
  tipMinor: number;
  refundedMinor: number;
  taxes: TaxLine[];
  lines: CheckLineView[];
  adjustments: CheckAdjustmentView[];
  payments: PaymentView[];
  /** Guest recognised at the till, with visit history (this check included). */
  customer: {
    id: string;
    fullName: string | null;
    phone: string | null;
    visits: number;
    spentMinor: number;
    lastVisitAt: string | null;
  } | null;
}

export interface DaySummary {
  date: string;
  timezone: string;
  currency: string;
  payments: { method: PosPaymentMethod; count: number; amountMinor: number; tipMinor: number }[];
  refunds: { method: PosPaymentMethod; count: number; amountMinor: number }[];
  grossMinor: number;
  refundMinor: number;
  netMinor: number;
  tipMinor: number;
  discountMinor: number;
  voidedLines: number;
  orders: { total: number; cancelled: number };
  openChecks: number;
  expectedCashMinor: number;
  closure: {
    id: string;
    countedCashMinor: number;
    differenceMinor: number;
    note: string | null;
    closedBy: string | null;
    closedAt: string;
  } | null;
}

export interface PaymentListItem extends PaymentView {
  check: { id: string; checkNumber: number; table: { number: number; name: string | null } | null };
}
