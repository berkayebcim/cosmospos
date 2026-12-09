import { z } from 'zod';
import { emailSchema, idSchema, nonNegativeMinorSchema, phoneSchema } from './common';

export const STOCK_UNITS = ['g', 'kg', 'ml', 'l', 'piece'] as const;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional()
    .transform((v) => v ?? null);

/** Stock quantity: up to 3 decimals (0.150 kg), bounded. */
const quantity = z
  .number()
  .finite()
  .max(1_000_000_000)
  .refine((v) => Math.abs(Math.round(v * 1000) - v * 1000) < 1e-6, 'En fazla 3 ondalık basamak.');
const positiveQuantity = quantity.refine((v) => v > 0, 'Miktar sıfırdan büyük olmalı.');
const note = z.string().trim().min(3, 'Açıklama en az 3 karakter olmalı.').max(280);

export const supplierSchema = z.object({
  name: z.string().trim().min(2).max(160),
  contactName: optionalText(120),
  phone: z
    .union([phoneSchema, z.literal('')])
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
  email: z
    .union([emailSchema, z.literal('')])
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
  taxNumber: z
    .string()
    .trim()
    .regex(/^(\d{10,11})?$/, 'Vergi/TC kimlik no 10 veya 11 haneli olmalı.')
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
  notes: optionalText(1000),
  isActive: z.boolean().default(true),
});

export const inventoryItemSchema = z.object({
  name: z.string().trim().min(2).max(160),
  sku: optionalText(64),
  unit: z.enum(STOCK_UNITS),
  unitCostMinor: nonNegativeMinorSchema.default(0),
  supplierId: idSchema.nullable().default(null),
  isActive: z.boolean().default(true),
});

export const inventoryListQuerySchema = z.object({
  search: z.string().trim().max(80).optional(),
  includeInactive: z.coerce.boolean().default(false),
});

export const stockQuerySchema = z.object({
  search: z.string().trim().max(80).optional(),
  filter: z.enum(['all', 'low', 'out']).default('all'),
});

export const stockMinimumSchema = z.object({
  minimumQuantity: quantity.refine((v) => v >= 0, 'Negatif olamaz.'),
});

export const stockMovementCreateSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('purchase_in'),
    idempotencyKey: idSchema,
    inventoryItemId: idSchema,
    quantity: positiveQuantity,
    /** Cost per unit for this delivery; updates the card's last cost. */
    unitCostMinor: nonNegativeMinorSchema.nullable().default(null),
    note: optionalText(280),
  }),
  z.object({
    type: z.literal('waste'),
    idempotencyKey: idSchema,
    inventoryItemId: idSchema,
    quantity: positiveQuantity,
    note,
  }),
  z.object({
    type: z.literal('manual_adjustment'),
    idempotencyKey: idSchema,
    inventoryItemId: idSchema,
    /** Signed: + adds, − removes. */
    quantity: quantity.refine((v) => v !== 0, 'Miktar sıfır olamaz.'),
    note,
  }),
  z.object({
    type: z.literal('count'),
    idempotencyKey: idSchema,
    inventoryItemId: idSchema,
    countedQuantity: quantity.refine((v) => v >= 0, 'Negatif olamaz.'),
    note: optionalText(280),
  }),
]);

export const stockTransferSchema = z.object({
  idempotencyKey: idSchema,
  toBranchId: idSchema,
  inventoryItemId: idSchema,
  quantity: positiveQuantity,
  note: optionalText(280),
});

export const STOCK_MOVEMENT_TYPES = [
  'purchase_in',
  'sale_out',
  'sale_reversal',
  'waste',
  'count_adjustment',
  'transfer_in',
  'transfer_out',
  'manual_adjustment',
] as const;

export const stockMovementQuerySchema = z.object({
  inventoryItemId: idSchema.optional(),
  type: z.enum(STOCK_MOVEMENT_TYPES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});

export const recipeSaveSchema = z.object({
  /** null = the product's generic recipe (all variants without their own). */
  variantId: idSchema.nullable().default(null),
  note: optionalText(500),
  items: z
    .array(z.object({ inventoryItemId: idSchema, quantity: positiveQuantity }))
    .max(50)
    .refine(
      (items) => new Set(items.map((i) => i.inventoryItemId)).size === items.length,
      'Aynı stok kalemi bir reçetede iki kez kullanılamaz.',
    ),
  /** Stock used by the product's extras (per selected extra, per unit). */
  modifiers: z
    .array(
      z.object({
        modifierId: idSchema,
        inventoryItemId: idSchema.nullable(),
        inventoryQuantity: positiveQuantity.nullable(),
      }),
    )
    .max(200)
    .default([]),
});
