import { z } from 'zod';
import { idSchema } from './common';

// --- salon screens ---------------------------------------------------------------------

export const DISPLAY_MODES = ['order_status', 'menu_board'] as const;

export const displayScreenSchema = z.object({
  name: z.string().trim().min(2).max(80),
  mode: z.enum(DISPLAY_MODES),
  message: z
    .string()
    .trim()
    .max(280)
    .nullish()
    .transform((v) => (v ? v : null)),
  slideSeconds: z.number().int().min(5).max(120).default(12),
  categoryIds: z.array(idSchema).max(100).default([]),
  isActive: z.boolean().default(true),
});

export const displayTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{22,64}$/);

// --- campaigns -------------------------------------------------------------------------

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/, 'Saat SS:DD biçiminde olmalı.');

export const campaignSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    branchId: idSchema.nullable().default(null),
    kind: z.enum(['percent', 'fixed_price']),
    /** percent: 1–90 */
    percent: z.number().min(0.01).max(90).nullish(),
    priceMinor: z.number().int().min(0).max(100_000_000).nullish(),
    productIds: z.array(idSchema).max(500).default([]),
    categoryIds: z.array(idSchema).max(100).default([]),
    daysOfWeek: z.array(z.number().int().min(1).max(7)).max(7).default([]),
    startTime: hhmm.nullish().transform((v) => v ?? null),
    endTime: hhmm.nullish().transform((v) => v ?? null),
    startsOn: z.iso
      .date()
      .nullish()
      .transform((v) => v ?? null),
    endsOn: z.iso
      .date()
      .nullish()
      .transform((v) => v ?? null),
    isActive: z.boolean().default(true),
  })
  .refine((v) => v.productIds.length + v.categoryIds.length > 0, {
    message: 'En az bir ürün veya kategori seçin.',
    path: ['productIds'],
  })
  .refine((v) => v.kind !== 'percent' || (v.percent ?? 0) > 0, {
    message: 'İndirim oranını girin.',
    path: ['percent'],
  })
  .refine((v) => v.kind !== 'fixed_price' || typeof v.priceMinor === 'number', {
    message: 'Kampanya fiyatını girin.',
    path: ['priceMinor'],
  })
  .refine((v) => v.kind !== 'fixed_price' || v.categoryIds.length === 0, {
    message: 'Sabit fiyat yalnızca seçili ürünlere uygulanır; kategori seçmeyin.',
    path: ['categoryIds'],
  })
  .refine((v) => (v.startTime === null) === (v.endTime === null), {
    message: 'Başlangıç ve bitiş saatini birlikte girin.',
    path: ['endTime'],
  })
  .refine((v) => v.startTime === null || v.startTime !== v.endTime, {
    message: 'Başlangıç ve bitiş saati aynı olamaz.',
    path: ['endTime'],
  })
  .refine((v) => !v.startsOn || !v.endsOn || v.startsOn <= v.endsOn, {
    message: 'Bitiş tarihi başlangıçtan önce olamaz.',
    path: ['endsOn'],
  });
