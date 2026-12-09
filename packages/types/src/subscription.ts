export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'canceled' | 'expired';
export type BillingCycle = 'monthly' | 'yearly';
export type PlanChangeStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export type InvoiceStatus = 'draft' | 'open' | 'paid' | 'failed' | 'void' | 'refunded';

export interface PlanFeatureView {
  key: string;
  enabled: boolean;
  limitValue: number | null;
  textValue: string | null;
}

export interface PlanView {
  id: string;
  code: string;
  name: string;
  description: string | null;
  priceMonthlyMinor: number;
  priceYearlyMinor: number;
  currency: string;
  trialDays: number;
  isActive: boolean;
  isPublic: boolean;
  features: PlanFeatureView[];
  /** Platform only: subscriptions on this plan (any status). */
  subscriptionCount?: number;
}

export interface InvoiceView {
  id: string;
  number: string;
  status: InvoiceStatus;
  periodStart: string;
  periodEnd: string;
  subtotalMinor: number;
  taxMinor: number;
  totalMinor: number;
  currency: string;
  dueAt: string | null;
  paidAt: string | null;
  paymentMethod: string | null;
  providerReference: string | null;
  note: string | null;
  createdAt: string;
}

export interface PlanChangeRequestView {
  id: string;
  plan: { id: string; code: string; name: string };
  billingCycle: BillingCycle;
  note: string | null;
  status: PlanChangeStatus;
  requestedBy: string | null;
  createdAt: string;
  decidedAt: string | null;
  decisionNote: string | null;
}

export interface SubscriptionView {
  id: string;
  status: SubscriptionStatus;
  billingCycle: BillingCycle;
  plan: { id: string; code: string; name: string };
  trialEndsAt: string | null;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  canceledAt: string | null;
  featureOverrides: Record<string, number | boolean | null>;
}

export interface TenantSubscriptionOverview {
  subscription: SubscriptionView | null;
  modules: string[];
  usage: {
    branches: { used: number; limit: number | null };
    users: { used: number; limit: number | null };
    tables: { used: number; limit: number | null };
  };
  plans: PlanView[];
  invoices: InvoiceView[];
  requests: PlanChangeRequestView[];
}

export interface PlatformSubscriptionRow {
  tenant: { id: string; name: string; slug: string; status: string; isDemo: boolean };
  subscription: SubscriptionView;
  pendingRequest: PlanChangeRequestView | null;
  openInvoices: number;
  /** Monthly-equivalent recurring revenue of this subscription (0 unless active). */
  mrrMinor: number;
}

export interface PlatformSubscriptionDetail extends PlatformSubscriptionRow {
  invoices: InvoiceView[];
  requests: PlanChangeRequestView[];
}

export interface PlatformBillingSummary {
  mrrMinor: number;
  arrMinor: number;
  byStatus: Record<SubscriptionStatus, number>;
  byPlan: { code: string; name: string; count: number; mrrMinor: number }[];
  pendingRequests: number;
  openInvoices: { count: number; totalMinor: number };
  paidLast30DaysMinor: number;
}
