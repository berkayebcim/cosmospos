import { z } from 'zod';
import { idSchema } from './common';
import { orderLineSchema } from './orders';

export const DELIVERY_PROVIDERS = ['yemeksepeti', 'getir', 'trendyol', 'migros'] as const;

/**
 * Keys each platform issues to the restaurant. Migros Yemek has no public API, so its
 * channel keeps free-form fields for an integrator.
 */
export const DELIVERY_CREDENTIAL_FIELDS: Record<
  (typeof DELIVERY_PROVIDERS)[number],
  { key: string; label: string; secret: boolean; hint?: string }[]
> = {
  trendyol: [
    { key: 'supplierId', label: 'Satıcı (Cari) ID', secret: false },
    { key: 'apiKey', label: 'API Key', secret: false },
    { key: 'apiSecret', label: 'API Secret', secret: true },
    {
      key: 'executorUser',
      label: 'Panel kullanıcısının e-postası',
      secret: false,
      hint: 'Trendyol her işlemde bir kullanıcı e-postası ister.',
    },
  ],
  getir: [
    { key: 'appSecretKey', label: 'App Secret Key', secret: true },
    { key: 'restaurantSecretKey', label: 'Restaurant Secret Key', secret: true },
  ],
  yemeksepeti: [
    { key: 'username', label: 'Middleware kullanıcı adı', secret: false },
    { key: 'password', label: 'Middleware parolası', secret: true },
    {
      key: 'middlewareUrl',
      label: 'Middleware adresi',
      secret: false,
      hint: 'Yemeksepeti entegrasyon ekibinin verdiği https://….restaurant-partners.com adresi.',
    },
    {
      key: 'pluginSecret',
      label: 'Ortak gizli anahtar (JWT secret)',
      secret: true,
      hint: 'Yemeksepeti’nin siparişleri imzalarken kullandığı anahtar.',
    },
  ],
  migros: [],
};

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

/** Platform API credentials as key/value pairs (e.g. client id/secret). Stored encrypted. */
const credentials = z
  .record(z.string().trim().min(1).max(60), z.string().trim().min(1).max(500))
  .refine((v) => Object.keys(v).length <= 10, 'En fazla 10 alan.');

export const deliveryChannelCreateSchema = z.object({
  branchId: idSchema,
  provider: z.enum(DELIVERY_PROVIDERS),
  externalStoreId: z.string().trim().min(1).max(120),
  autoAccept: z.boolean().default(false),
  commissionBps: z.number().int().min(0).max(10000).default(0),
  credentials: credentials.optional(),
  prepMinutes: z.number().int().min(5).max(180).optional(),
});

export const deliveryChannelUpdateSchema = z.object({
  externalStoreId: z.string().trim().min(1).max(120).optional(),
  autoAccept: z.boolean().optional(),
  commissionBps: z.number().int().min(0).max(10000).optional(),
  status: z.enum(['active', 'disabled']).optional(),
  /** null removes stored credentials. */
  credentials: credentials.nullable().optional(),
  prepMinutes: z.number().int().min(5).max(180).optional(),
});

export const deliveryMappingSaveSchema = z.object({
  rows: z
    .array(
      z.object({
        externalCode: z.string().trim().min(1).max(120),
        productId: idSchema,
        variantId: idSchema.nullish().transform((v) => v ?? null),
      }),
    )
    .max(1000)
    .refine(
      (r) => new Set(r.map((x) => x.externalCode)).size === r.length,
      'Aynı platform kodu iki kez kullanılamaz.',
    ),
});

const deliveryInfo = z
  .object({
    customerName: optText(120),
    phone: optText(40),
    address: optText(500),
    courier: z
      .enum(['platform', 'restaurant'])
      .nullish()
      .transform((v) => v ?? null),
    paymentNote: optText(120),
    displayCode: optText(40),
    paymentType: z
      .enum(['prepaid', 'cash', 'card', 'on_delivery'])
      .nullish()
      .transform((v) => v ?? null),
  })
  .nullish()
  .transform((v) => v ?? null);

/**
 * CosmosPos's signed generic delivery-order format. Official platform adapters
 * translate their payloads into this shape; integrators may post it directly.
 */
export const deliveryWebhookOrderSchema = z.object({
  event: z.literal('order.created'),
  externalOrderId: z.string().trim().min(1).max(120),
  items: z
    .array(
      z.object({
        externalCode: z.string().trim().min(1).max(120),
        quantity: z.number().int().min(1).max(99),
        note: optText(280),
      }),
    )
    .min(1)
    .max(100),
  note: optText(500),
  totalMinor: z
    .number()
    .int()
    .min(0)
    .max(100_000_000)
    .nullish()
    .transform((v) => v ?? null),
  delivery: deliveryInfo,
});

export const deliveryWebhookCancelSchema = z.object({
  event: z.literal('order.cancelled'),
  externalOrderId: z.string().trim().min(1).max(120),
  reason: optText(280),
});

export const deliveryWebhookSchema = z.discriminatedUnion('event', [
  deliveryWebhookOrderSchema,
  deliveryWebhookCancelSchema,
]);

/** Staff key in a platform order from the platform tablet (until the API adapter is live). */
export const deliveryManualOrderSchema = z.object({
  externalOrderId: z.string().trim().min(1).max(120),
  items: z.array(orderLineSchema).min(1).max(100),
  note: optText(500),
  totalMinor: z
    .number()
    .int()
    .min(0)
    .max(100_000_000)
    .nullish()
    .transform((v) => v ?? null),
  delivery: deliveryInfo,
});

export const deliveryRejectSchema = z.object({
  reason: z.string().trim().min(3).max(280),
  /** One of the platform's own reasons (reject-options). */
  reasonId: z.string().trim().min(1).max(60).nullish(),
});
