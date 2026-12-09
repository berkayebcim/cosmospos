import { z } from 'zod';
import { idSchema } from './common';

/** Phase 6 — orders (QR guests and staff). */

const note = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

export const MAX_ORDER_LINES = 50;
export const MAX_LINE_QUANTITY = 50;

export const orderLineSchema = z.object({
  productId: idSchema,
  /** Required when the product has variants. */
  variantId: idSchema.nullish().transform((v) => v ?? null),
  modifierIds: z.array(idSchema).max(30).default([]),
  /** Removable ingredients the guest wants left out. */
  removedIngredientIds: z.array(idSchema).max(30).default([]),
  quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY),
  note: note(280),
});

const lines = z.array(orderLineSchema).min(1).max(MAX_ORDER_LINES);

/** Opaque random id of a guest device (no personal data). */
export const guestKeySchema = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/);

export const guestOrderSchema = z.object({
  /** Client-generated; resending the same key returns the same order. */
  idempotencyKey: z.uuid(),
  guestKey: guestKeySchema,
  note: note(500),
  items: lines,
});

export const staffOrderSchema = z.object({
  idempotencyKey: z.uuid(),
  /** Null = order without a table (counter / takeaway at the POS). */
  tableId: idSchema.nullable(),
  source: z.enum(['waiter', 'pos']),
  note: note(500),
  items: lines,
});

/** Manual order transitions from staff screens. */
export const orderActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('accept') }),
  z.object({ action: z.literal('reject'), reason: z.string().trim().min(3).max(280) }),
  z.object({ action: z.literal('cancel'), reason: z.string().trim().min(3).max(280) }),
]);

export const ORDER_LIST_STATUSES = [
  'active',
  'pending_acceptance',
  'ready',
  'closed',
  'all',
] as const;

export const orderListQuerySchema = z.object({
  status: z.enum(ORDER_LIST_STATUSES).default('active'),
  tableId: idSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
