import { z } from 'zod';
import { idSchema } from './common';

const reason = z.string().trim().min(3, 'Gerekçe en az 3 karakter olmalı.').max(280);

export const POS_PAYMENT_METHODS = ['cash', 'card_manual', 'other'] as const;

export const checkListQuerySchema = z.object({
  status: z.enum(['open', 'closed']).default('open'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const checkDiscountSchema = z
  .object({
    kind: z.enum(['percent', 'amount']),
    /** Percent: 1–100. Amount: minor units. */
    value: z.number().int().positive(),
    reason,
  })
  .refine((d) => d.kind !== 'percent' || d.value <= 100, {
    path: ['value'],
    message: 'Yüzde 1 ile 100 arasında olmalı.',
  });

export const checkItemVoidSchema = z.object({ reason });

export const paymentCreateSchema = z
  .object({
    idempotencyKey: z.string().uuid(),
    method: z.enum(POS_PAYMENT_METHODS),
    amountMinor: z.number().int().positive(),
    /** Cash handed over by the guest; change = tendered − amount − tip. */
    tenderedMinor: z.number().int().positive().optional().nullable(),
    tipMinor: z.number().int().min(0).default(0),
    /** Card slip / terminal reference, meal card name, etc. */
    reference: z.string().trim().max(80).optional().nullable(),
  })
  .refine(
    (p) => p.method !== 'cash' || !p.tenderedMinor || p.tenderedMinor >= p.amountMinor + p.tipMinor,
    {
      path: ['tenderedMinor'],
      message: 'Alınan nakit, tutar ve bahşişten az olamaz.',
    },
  );

export const refundCreateSchema = z.object({
  idempotencyKey: z.string().uuid(),
  amountMinor: z.number().int().positive(),
  reason,
});

/** Staff settles a refund whose result the payment provider never confirmed. */
export const refundResolveSchema = z.object({
  outcome: z.enum(['succeeded', 'failed']),
  note: reason,
});

const businessDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tarih YYYY-AA-GG biçiminde olmalı.');

export const dayQuerySchema = z.object({ date: businessDate });

export const dayCloseSchema = z.object({
  date: businessDate,
  countedCashMinor: z.number().int().min(0),
  note: z.string().trim().max(500).optional().nullable(),
});

export const paymentListQuerySchema = z.object({
  date: businessDate,
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});

export const checkCustomerSchema = z.object({
  customerId: idSchema.nullable(),
});
