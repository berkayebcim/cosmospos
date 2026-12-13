import { z } from 'zod';
import { idSchema } from './common';
import { guestKeySchema } from './orders';

export const PAYMENT_PROVIDERS = ['iyzico', 'paytr', 'sipay', 'garanti'] as const;

const key = (min: number) =>
  z
    .string()
    .trim()
    .min(min, 'Bu alan zorunlu.')
    .max(200)
    .regex(/^[\x21-\x7e]+$/, 'Anahtar boşluk veya Türkçe karakter içeremez.');

/** Merchant keys as issued in the provider's own panel. Write-only. */
export const PAYMENT_CREDENTIALS = {
  iyzico: z.strictObject({ apiKey: key(8), secretKey: key(8) }),
  paytr: z.strictObject({
    merchantId: z
      .string()
      .trim()
      .regex(/^\d{3,12}$/, 'Mağaza no yalnızca rakamlardan oluşur.'),
    merchantKey: key(8),
    merchantSalt: key(8),
  }),
  sipay: z.strictObject({ appId: key(8), appSecret: key(8), merchantKey: key(8) }),
  garanti: z.strictObject({
    terminalId: z
      .string()
      .trim()
      .regex(/^\d{8}$/, 'Terminal no 8 rakamdır.'),
    merchantId: z
      .string()
      .trim()
      .regex(/^\d{5,12}$/, 'Üye işyeri no yalnızca rakamlardan oluşur.'),
    provisionPassword: key(4),
    storeKey: key(4),
    /** PROVRFN password; refunds go back through the bank only when it is given. */
    refundPassword: z.union([z.literal(''), key(4)]).default(''),
  }),
} as const;

export const paymentAccountSaveSchema = z.discriminatedUnion('provider', [
  z.object({
    provider: z.literal('iyzico'),
    isSandbox: z.boolean(),
    credentials: PAYMENT_CREDENTIALS.iyzico,
  }),
  z.object({
    provider: z.literal('paytr'),
    isSandbox: z.boolean(),
    credentials: PAYMENT_CREDENTIALS.paytr,
  }),
  z.object({
    provider: z.literal('sipay'),
    isSandbox: z.boolean(),
    credentials: PAYMENT_CREDENTIALS.sipay,
  }),
  z.object({
    provider: z.literal('garanti'),
    isSandbox: z.boolean(),
    credentials: PAYMENT_CREDENTIALS.garanti,
  }),
]);

export const paymentAccountStatusSchema = z.object({ status: z.enum(['active', 'disabled']) });

/** Card-payer details the providers require; passed through, never stored. */
export const guestPaymentSchema = z.object({
  idempotencyKey: z.uuid(),
  guestKey: guestKeySchema,
  checkId: idSchema,
  amountMinor: z.number().int().min(100, 'En az 1 TL ödenebilir.').max(100_000_000),
  buyer: z.object({
    name: z
      .string()
      .trim()
      .min(3, 'Ad soyad yazın.')
      .max(60)
      .refine((v) => /\S\s+\S/.test(v), 'Ad ve soyadı birlikte yazın.'),
    email: z.email('Geçerli bir e-posta yazın.').max(100),
    phone: z
      .string()
      .trim()
      .transform((v) => v.replace(/[\s()-]/g, '').replace(/^(\+90|90|0)(?=5)/, ''))
      .refine((v) => /^5\d{9}$/.test(v), 'Cep telefonunu 5XX XXX XX XX biçiminde yazın.'),
  }),
});
