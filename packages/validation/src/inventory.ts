import { z } from 'zod';
import { emailSchema, idSchema, nonNegativeMinorSchema, phoneSchema } from './common';

export const STOCK_UNITS = ['g', 'kg', 'ml', 'l', 'piece'] as const;

/** NULL = unknown (never treated as 0). */
const nutrient = z.number().min(0).max(100_000).nullable().default(null);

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
  /** Per 100 g / 100 ml (per piece for unit = piece). Omitted = unchanged, null = clear. */
  nutrition: z
    .object({
      energyKcal: nutrient,
      proteinG: nutrient,
      carbohydrateG: nutrient,
      fatG: nutrient,
      saturatedFatG: nutrient,
      sugarG: nutrient,
      fiberG: nutrient,
      saltG: nutrient,
    })
    .nullable()
    .optional(),
  /** Omitted = unchanged. */
  allergens: z
    .array(
      z.object({
        code: z.string().min(2).max(32),
        presence: z.enum(['contains', 'may_contain']),
      }),
    )
    .max(20)
    .refine(
      (a) => new Set(a.map((x) => x.code)).size === a.length,
      'Aynı alerjen iki kez seçilemez.',
    )
    .optional(),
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

export const recipeNutritionQuerySchema = z.object({
  variantId: idSchema.optional(),
});

export const SUPPLIER_TRANSACTION_TYPES = ['invoice', 'payment'] as const;

export const supplierTransactionSchema = z
  .object({
    type: z.enum(SUPPLIER_TRANSACTION_TYPES),
    amountMinor: z.number().int().min(1).max(10_000_000_000),
    occurredOn: z.iso.date(),
    dueOn: z.iso
      .date()
      .nullish()
      .transform((v) => v ?? null),
    method: z
      .enum(['cash', 'card_manual', 'online', 'other'])
      .nullish()
      .transform((v) => v ?? null),
    branchId: idSchema.nullish().transform((v) => v ?? null),
    reference: optionalText(80),
    description: z.string().trim().min(2).max(280),
  })
  .refine((v) => v.type === 'payment' || v.method === null, {
    message: 'Ödeme yöntemi yalnızca ödemede seçilir.',
    path: ['method'],
  })
  .refine((v) => v.type === 'invoice' || v.dueOn === null, {
    message: 'Vade yalnızca faturada girilir.',
    path: ['dueOn'],
  });

export const supplierTransactionVoidSchema = z.object({
  reason: z.string().trim().min(3).max(280),
});

export const supplierLedgerQuerySchema = z.object({
  includeVoided: z.coerce.boolean().default(false),
});
