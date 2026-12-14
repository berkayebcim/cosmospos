import { z } from 'zod';
import { idSchema } from './common';

/**
 * New-generation cash registers (ÖKC) CosmosPos can hand a receipt to through a bridge.
 * None of them has a public API: each needs the maker's integration agreement and a
 * test device, so a brand is only marked ready once it was tested on a real device.
 */
export const FISCAL_BRANDS = [
  { key: 'inpos', name: 'inPOS', examples: 'M530' },
  { key: 'hugin', name: 'Hugin', examples: 'Tiger T300, FP300' },
  { key: 'beko', name: 'Beko', examples: '300TR, X30TR' },
  { key: 'paygo', name: 'PayGo', examples: 'SP630 Pro' },
  { key: 'ingenico', name: 'Ingenico', examples: 'iWE280' },
  { key: 'pavo', name: 'Pavo', examples: '' },
  { key: 'pax', name: 'PAX', examples: '' },
] as const;
export const FISCAL_BRAND_KEYS = FISCAL_BRANDS.map((b) => b.key) as [
  (typeof FISCAL_BRANDS)[number]['key'],
  ...(typeof FISCAL_BRANDS)[number]['key'][],
];
/** Brands whose bridge driver was tested on a real device. */
export const FISCAL_READY_BRANDS: readonly string[] = [];

export const FISCAL_CONNECTIONS = ['gmp3', 'tsm'] as const;

/** KDV rate in basis points ("1000" = %10) -> department number on the device. */
export const fiscalDepartmentsSchema = z
  .record(
    z.string().regex(/^\d{1,5}$/, 'KDV oranı geçersiz.'),
    z.number().int().min(1, 'Departman 1–99 arası olmalı.').max(99, 'Departman 1–99 arası olmalı.'),
  )
  .refine((d) => Object.keys(d).every((k) => Number(k) <= 10_000), 'KDV oranı geçersiz.')
  .refine(
    (d) => new Set(Object.values(d)).size === Object.values(d).length,
    'Bir departman yalnızca bir KDV oranına bağlanabilir.',
  );

export const fiscalDeviceSaveSchema = z.strictObject({
  branchId: idSchema,
  name: z.string().trim().min(1, 'Cihaz adı zorunlu.').max(80),
  brand: z.enum(FISCAL_BRAND_KEYS),
  model: z.string().trim().max(60).optional().nullable(),
  serialNo: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{6,20}$/, 'Mali sicil no 6–20 harf veya rakamdır.'),
  connection: z.enum(FISCAL_CONNECTIONS),
  departments: fiscalDepartmentsSchema,
  isActive: z.boolean().default(true),
});

export const fiscalReceiptCreateSchema = z.strictObject({ deviceId: idSchema });

/** A cashier settling a receipt whose outcome the bridge never reported. */
export const fiscalReceiptResolveSchema = z.discriminatedUnion('outcome', [
  z.strictObject({
    outcome: z.literal('printed'),
    fiscalNo: z.string().trim().min(1, 'Fiş no zorunlu.').max(40),
  }),
  z.strictObject({ outcome: z.literal('failed') }),
]);

export const fiscalBridgeHeartbeatSchema = z.strictObject({
  version: z.string().trim().min(1).max(60),
});

export const fiscalBridgeResultSchema = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('printed'),
    fiscalNo: z.string().trim().min(1).max(40),
    zNo: z.string().trim().max(20).optional().nullable(),
  }),
  z.strictObject({
    status: z.literal('failed'),
    error: z.string().trim().min(1).max(500),
  }),
]);
