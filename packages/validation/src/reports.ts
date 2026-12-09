import { z } from 'zod';
import { idSchema } from './common';

export const EXPENSE_CATEGORIES = [
  'rent',
  'utilities',
  'salary',
  'supplies',
  'marketing',
  'maintenance',
  'tax',
  'fees',
  'other',
] as const;

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Tarih YYYY-AA-GG biçiminde olmalı.')
  .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), 'Geçersiz tarih.');

export const expenseCreateSchema = z.object({
  /** null = business-wide expense. */
  branchId: idSchema.nullable().default(null),
  category: z.enum(EXPENSE_CATEGORIES),
  description: z.string().trim().min(2).max(280),
  amountMinor: z.number().int().positive().max(10_000_000_000),
  incurredOn: isoDate,
  supplierId: idSchema.nullable().default(null),
  reference: z
    .string()
    .trim()
    .max(80)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
});

export const expenseVoidSchema = z.object({
  reason: z.string().trim().min(3, 'Gerekçe en az 3 karakter olmalı.').max(280),
});

const range = z
  .object({
    from: isoDate,
    to: isoDate,
    /** Omitted = all branches the user may see. */
    branchId: idSchema.optional(),
  })
  .refine((v) => v.from <= v.to, { message: 'Başlangıç bitişten sonra olamaz.', path: ['from'] })
  .refine(
    (v) =>
      (Date.parse(`${v.to}T00:00:00Z`) - Date.parse(`${v.from}T00:00:00Z`)) / 86_400_000 <= 366,
    { message: 'En fazla 1 yıllık aralık seçilebilir.', path: ['to'] },
  );

export const expenseListQuerySchema = z.intersection(
  range,
  z.object({
    category: z.enum(EXPENSE_CATEGORIES).optional(),
    includeVoided: z.coerce.boolean().default(false),
  }),
);

export const reportQuerySchema = z.intersection(
  range,
  z.object({ granularity: z.enum(['day', 'week', 'month']).default('day') }),
);
