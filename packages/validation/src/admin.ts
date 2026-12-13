import { z } from 'zod';
import { emailSchema, idSchema, paginationSchema, phoneSchema } from './common';

const optionalText = (max: number) => z.string().trim().max(max).optional().nullable();
const isoDate = z.iso.date();
const isoDateTime = z.iso.datetime({ offset: true });
/** Free-text search: trimmed, bounded, empty treated as absent. */
export const searchText = z
  .string()
  .trim()
  .max(100)
  .optional()
  .transform((v) => (v ? v : undefined));
export const booleanQuery = z
  .enum(['true', 'false'])
  .optional()
  .transform((v) => (v === undefined ? undefined : v === 'true'));

// --- Employees (staff cards) ---------------------------------------------------

export const employeeCreateSchema = z.object({
  branchId: idSchema,
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  phone: phoneSchema.optional().nullable(),
  position: optionalText(80),
  hiredAt: isoDate.optional().nullable(),
  /** Optional link to a login account of the same tenant. */
  userId: idSchema.optional().nullable(),
});
export const employeeUpdateSchema = employeeCreateSchema
  .partial()
  .extend({
    terminatedAt: isoDate.optional().nullable(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Değişiklik yok' });
export const employeeQuerySchema = paginationSchema.extend({
  branchId: idSchema.optional(),
  search: searchText,
  active: booleanQuery,
  /** Cards with / without a sign-in account. */
  account: z.enum(['with', 'without']).optional(),
  /** Cards with / without a PIN. */
  pin: z.enum(['with', 'without']).optional(),
});
export const employeeSummaryQuerySchema = z.object({ branchId: idSchema.optional() });

// --- Shifts -------------------------------------------------------------------

export const shiftCreateSchema = z
  .object({
    employeeId: idSchema,
    startsAt: isoDateTime,
    endsAt: isoDateTime,
    note: optionalText(500),
  })
  .refine((v) => new Date(v.endsAt) > new Date(v.startsAt), {
    message: 'Bitiş, başlangıçtan sonra olmalı',
    path: ['endsAt'],
  })
  .refine((v) => new Date(v.endsAt).getTime() - new Date(v.startsAt).getTime() <= 24 * 3_600_000, {
    message: 'Bir vardiya en fazla 24 saat olabilir',
    path: ['endsAt'],
  });
export const shiftUpdateSchema = z
  .object({
    startsAt: isoDateTime.optional(),
    endsAt: isoDateTime.optional(),
    note: optionalText(500),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Değişiklik yok' });
export const shiftQuerySchema = z
  .object({
    branchId: idSchema,
    from: isoDateTime,
    to: isoDateTime,
    employeeId: idSchema.optional(),
  })
  .refine((v) => new Date(v.to) > new Date(v.from), { message: 'Geçersiz tarih aralığı' })
  .refine((v) => new Date(v.to).getTime() - new Date(v.from).getTime() <= 62 * 86_400_000, {
    message: 'En fazla 62 günlük aralık sorgulanabilir',
  });
export const shiftCancelSchema = z.object({ reason: optionalText(500) });

// --- Customers (KVKK: minimum data, explicit consent timestamps) --------------

export const customerCreateSchema = z
  .object({
    fullName: optionalText(160),
    phone: phoneSchema.optional().nullable(),
    email: emailSchema.optional().nullable(),
    notes: optionalText(2000),
    /** The customer was shown the KVKK privacy notice (aydınlatma metni). */
    kvkkNoticeAccepted: z.boolean().optional(),
    /** Explicit, separate consent for marketing communication. */
    marketingConsent: z.boolean().optional(),
  })
  .refine((v) => Boolean(v.fullName || v.phone || v.email), {
    message: 'Ad, telefon veya e-postadan en az biri gerekli',
    path: ['fullName'],
  });
export const customerUpdateSchema = z
  .object({
    fullName: optionalText(160),
    phone: phoneSchema.optional().nullable(),
    email: emailSchema.optional().nullable(),
    notes: optionalText(2000),
    kvkkNoticeAccepted: z.boolean().optional(),
    marketingConsent: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Değişiklik yok' });
export const customerQuerySchema = paginationSchema.extend({ search: searchText });

// --- Tenant settings ------------------------------------------------------------

export const tenantSettingsUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(160).optional(),
    legalName: optionalText(200),
    contactEmail: emailSchema.optional().nullable(),
    contactPhone: phoneSchema.optional().nullable(),
    website: z
      .url({ protocol: /^https$/ })
      .max(300)
      .optional()
      .nullable(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Değişiklik yok' });

// --- Support access (OI-27) -----------------------------------------------------

export const supportAccessRequestSchema = z.object({
  reason: z.string().trim().min(10).max(1000),
  durationHours: z.number().int().min(1).max(72),
});
export const supportAccessDecisionSchema = z.object({
  approve: z.boolean(),
  /** Tenant may shorten (never extend) the requested duration. */
  durationHours: z.number().int().min(1).max(72).optional(),
  note: optionalText(500),
});

// --- Platform ---------------------------------------------------------------------

export const platformTenantQuerySchema = paginationSchema.extend({
  search: searchText,
  status: z.enum(['trial', 'active', 'suspended', 'inactive']).optional(),
});
export const platformTenantUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(160).optional(),
    legalName: optionalText(200),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Değişiklik yok' });
export const platformAuditQuerySchema = paginationSchema.extend({
  tenantId: idSchema.optional(),
  /** true = only platform-level entries (tenant_id NULL). */
  platformOnly: booleanQuery,
  action: z.string().max(80).optional(),
});

// --- Notifications ------------------------------------------------------------------

export const notificationQuerySchema = paginationSchema.extend({ unreadOnly: booleanQuery });
