import { z } from 'zod';
import { idSchema } from './common';

export const BILLING_CYCLES = ['monthly', 'yearly'] as const;
export const SUBSCRIPTION_STATUSES = [
  'trialing',
  'active',
  'past_due',
  'canceled',
  'expired',
] as const;
export const PLAN_FEATURE_KEYS = [
  'limit.branches',
  'limit.users',
  'limit.tables',
  'module.qr_menu',
  'module.orders',
  'module.kitchen',
  'module.waiter',
  'module.pos',
  'module.stock',
  'module.reports',
  'module.integrations',
  'feature.white_label',
] as const;

const note = z
  .string()
  .trim()
  .max(500)
  .nullable()
  .optional()
  .transform((v) => (v ? v : null));

const isoDateTime = z.iso.datetime({ offset: true });

/** Restaurant owner asks for another plan; applied by the platform (no online payment yet). */
export const planChangeRequestSchema = z.object({
  planId: idSchema,
  billingCycle: z.enum(BILLING_CYCLES),
  note,
});

export const subscriptionCancelSchema = z.object({
  /** true = stop renewing at the end of the period; false = keep renewing. */
  cancelAtPeriodEnd: z.boolean(),
});

export const platformSubscriptionQuerySchema = z.object({
  status: z.enum(SUBSCRIPTION_STATUSES).optional(),
  pending: z.coerce.boolean().optional(),
  search: z.string().trim().max(80).optional(),
});

const overrideValue = z.union([z.number().int().min(0).max(100_000), z.boolean(), z.null()]);

export const platformSubscriptionUpdateSchema = z
  .object({
    planId: idSchema.optional(),
    billingCycle: z.enum(BILLING_CYCLES).optional(),
    status: z.enum(SUBSCRIPTION_STATUSES).optional(),
    trialEndsAt: isoDateTime.nullable().optional(),
    currentPeriodEnd: isoDateTime.optional(),
    cancelAtPeriodEnd: z.boolean().optional(),
    featureOverrides: z.partialRecord(z.enum(PLAN_FEATURE_KEYS), overrideValue).optional(),
    reason: z.string().trim().min(3, 'Gerekçe en az 3 karakter olmalı.').max(280),
  })
  .refine((v) => Object.keys(v).some((k) => k !== 'reason'), { message: 'Değişiklik yok.' });

export const planDecisionSchema = z.object({
  approve: z.boolean(),
  note,
});

export const invoiceCreateSchema = z
  .object({
    periodStart: isoDateTime,
    periodEnd: isoDateTime,
    subtotalMinor: z.number().int().min(0).max(10_000_000_000),
    /** KDV rate in percent; the platform confirms the rate (no legal default is assumed in code). */
    taxRatePercent: z.number().min(0).max(100),
    dueAt: isoDateTime.nullable().optional(),
    note,
  })
  .refine((v) => v.periodStart < v.periodEnd, {
    message: 'Dönem sonu başlangıçtan sonra olmalı.',
    path: ['periodEnd'],
  });

export const invoicePaidSchema = z.object({
  paymentMethod: z.enum(['bank_transfer', 'card_manual', 'cash', 'other']),
  reference: z.string().trim().min(2).max(120),
  paidAt: isoDateTime.optional(),
});

export const invoiceVoidSchema = z.object({
  reason: z.string().trim().min(3).max(280),
});

export const planUpdateSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  priceMonthlyMinor: z.number().int().min(0).max(10_000_000_000).optional(),
  priceYearlyMinor: z.number().int().min(0).max(100_000_000_000).optional(),
  trialDays: z.number().int().min(0).max(365).optional(),
  isPublic: z.boolean().optional(),
  features: z
    .array(
      z.object({
        key: z.enum(PLAN_FEATURE_KEYS),
        enabled: z.boolean(),
        limitValue: z.number().int().min(0).max(100_000).nullable(),
      }),
    )
    .max(PLAN_FEATURE_KEYS.length)
    .optional(),
});
