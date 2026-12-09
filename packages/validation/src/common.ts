import { z } from 'zod';
import { isGuessablePassword } from './password-strength';

/** UUID (any version; we generate v7). */
export const idSchema = z.uuid();

/** Integer amount in minor units (kuruş). */
export const minorUnitsSchema = z.number().int().safe();
export const nonNegativeMinorSchema = minorUnitsSchema.nonnegative();

/** Tax rate in basis points, 0..10000. */
export const taxRateBpsSchema = z.number().int().min(0).max(10_000);

/** URL-safe slug used for restaurants and branches in public menu URLs. */
export const slugSchema = z
  .string()
  .trim()
  .min(2)
  .max(63)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Yalnızca küçük harf, rakam ve tire kullanılabilir');

export const emailSchema = z.email().trim().toLowerCase().max(254);

/** E.164-ish phone number, permissive for local formats but bounded. */
export const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[0-9 ()-]{7,20}$/, 'Geçerli bir telefon numarası girin');

/** IANA timezone, validated against the runtime's Intl database. */
export const timezoneSchema = z.string().refine((tz) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}, 'Geçersiz saat dilimi');

export const currencySchema = z.string().regex(/^[A-Z]{3}$/, 'ISO 4217 para birimi kodu');

/**
 * Password policy: length over complexity (NIST SP 800-63B).
 * Breached-password screening is added server-side in Phase 2.
 */
export const passwordSchema = z
  .string()
  .min(12, 'En az 12 karakter')
  .max(128)
  .refine(
    (v) => !isGuessablePassword(v),
    'Bu şifre kolay tahmin edilir; daha özgün bir şifre seçin',
  );

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type Pagination = z.infer<typeof paginationSchema>;
