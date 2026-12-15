import { z } from 'zod';
import {
  currencySchema,
  emailSchema,
  idSchema,
  passwordSchema,
  phoneSchema,
  slugSchema,
  timezoneSchema,
} from './common';

/** Staff sign-in name: 3–32 characters, lower-case letters, digits, dot, dash, underscore. */
export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^[a-z0-9](?:[a-z0-9._-]{1,30})[a-z0-9]$/,
    'Kullanıcı adı 3–32 karakter olmalı; küçük harf, rakam, nokta, tire ve alt çizgi kullanın',
  );

/**
 * One sign-in screen for everyone: `login` is an e-mail address or a staff
 * username (`email` is still accepted for older clients). Which screens the
 * session opens follows from the account's duty, not from the page.
 */
export const loginSchema = z
  .object({
    login: z.string().trim().toLowerCase().min(1).max(254).optional(),
    email: z.string().trim().toLowerCase().min(1).max(254).optional(),
    // Login accepts any non-empty password: policy is enforced when it is set.
    password: z.string().min(1).max(128),
  })
  .refine((v) => Boolean(v.login ?? v.email), {
    message: 'E-posta veya kullanıcı adı girin',
    path: ['login'],
  })
  .transform((v) => ({ login: (v.login ?? v.email)!, password: v.password }));
export type LoginInput = z.infer<typeof loginSchema>;

export const totpCodeSchema = z.string().regex(/^\d{6}$/, '6 haneli kod girin');
export const recoveryCodeSchema = z
  .string()
  .trim()
  .regex(/^[a-fA-F0-9]{5}-?[a-fA-F0-9]{5}$/, 'Geçersiz kurtarma kodu');

/** One-time token from an invitation / reset link or an MFA challenge. */
export const opaqueTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{32,128}$/, 'Geçersiz bağlantı');

export const mfaVerifySchema = z
  .object({
    challengeToken: opaqueTokenSchema,
    code: totpCodeSchema.optional(),
    recoveryCode: recoveryCodeSchema.optional(),
  })
  .refine((v) => Boolean(v.code) !== Boolean(v.recoveryCode), {
    message: 'Doğrulama kodu veya kurtarma kodundan yalnızca biri gönderilmelidir',
  });

export const mfaEnrollStartSchema = z.object({ challengeToken: opaqueTokenSchema });
export const mfaEnrollConfirmSchema = z.object({
  challengeToken: opaqueTokenSchema,
  code: totpCodeSchema,
});
export const mfaActivateSchema = z.object({ code: totpCodeSchema });
export const mfaDisableSchema = z.object({
  password: z.string().min(1).max(128),
  code: totpCodeSchema,
});

export const tokenInspectSchema = z.object({ token: opaqueTokenSchema });
export const acceptInvitationSchema = z.object({
  token: opaqueTokenSchema,
  password: passwordSchema,
  fullName: z.string().trim().min(2).max(160).optional(),
});
export const forgotPasswordSchema = z.object({ email: emailSchema });
export const resetPasswordSchema = z.object({ token: opaqueTokenSchema, password: passwordSchema });
export const changePasswordSchema = z
  .object({ currentPassword: z.string().min(1).max(128), newPassword: passwordSchema })
  .refine((v) => v.currentPassword !== v.newPassword, {
    message: 'Yeni şifre mevcut şifreyle aynı olamaz',
    path: ['newPassword'],
  });

export const pinSchema = z.string().regex(/^\d{4,6}$/, '4-6 haneli PIN');
export const setPinSchema = z.object({ pin: pinSchema });
export const verifyPinSchema = z.object({ employeeId: idSchema, pin: pinSchema });

// --- Tenant administration ---------------------------------------------------

const optionalText = (max: number) => z.string().trim().max(max).optional().nullable();

const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'SS:DD biçiminde saat girin');
const openingInterval = z
  .object({ open: timeOfDay, close: timeOfDay })
  .refine((v) => v.open !== v.close, { message: 'Açılış ve kapanış aynı olamaz', path: ['close'] });
export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
/** Weekly hours in branch local time; a close earlier than open runs past midnight. */
const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
/** True when two same-day intervals share any minute (closing past midnight counts to 24:00+). */
export function intervalsOverlap(intervals: { open: string; close: string }[]): boolean {
  const spans = intervals
    .map(({ open, close }) => {
      const start = toMinutes(open);
      let end = toMinutes(close);
      if (end <= start) end += 24 * 60;
      return [start, end] as const;
    })
    .sort((a, b) => a[0] - b[0]);
  return spans.some((s, i) => i > 0 && s[0] < spans[i - 1]![1]);
}
export const openingHoursSchema = z.partialRecord(
  z.enum(WEEKDAYS),
  z
    .array(openingInterval)
    .max(3)
    .refine((v) => !intervalsOverlap(v), { message: 'Aynı gündeki saat aralıkları çakışamaz' }),
);

export const branchCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: slugSchema,
  addressLine: optionalText(300),
  city: optionalText(80),
  district: optionalText(80),
  postalCode: optionalText(16),
  phone: optionalText(32),
  email: emailSchema.optional().nullable(),
  taxOffice: optionalText(120),
  taxNumber: z
    .string()
    .trim()
    .regex(/^\d{10,11}$/, 'Vergi/T.C. kimlik numarası 10-11 haneli olmalı')
    .optional()
    .nullable(),
  timezone: timezoneSchema.default('Europe/Istanbul'),
  currency: currencySchema.default('TRY'),
  defaultTaxRateBps: z.number().int().min(0).max(10_000).default(1000),
  openingHours: openingHoursSchema.optional(),
  stockDeduction: z.enum(['on_accept', 'on_ready', 'on_payment']).optional(),
  requireKitchenAcceptance: z.boolean().optional(),
});
export const branchUpdateSchema = branchCreateSchema
  .omit({ slug: true })
  .partial()
  .extend({ isActive: z.boolean().optional() });

export const roleAssignmentSchema = z.object({
  roleId: idSchema,
  /** null = all branches of the tenant. */
  branchId: idSchema.nullable(),
});

export const inviteUserSchema = z.object({
  email: emailSchema,
  fullName: z.string().trim().min(2).max(160),
  assignments: z.array(roleAssignmentSchema).min(1).max(20),
});
/**
 * A manager creates a staff profile directly: duty (role and branch), a
 * username and a password they hand over. No e-mail or invitation needed.
 */
export const createStaffAccountSchema = z
  .object({
    fullName: z.string().trim().min(2).max(160),
    username: usernameSchema,
    password: passwordSchema,
    assignments: z.array(roleAssignmentSchema).min(1).max(20),
    /** Link the new account to this existing staff card (one without an account). */
    employeeId: idSchema.optional().nullable(),
    /** Or open a staff card for it in the first assigned branch. */
    createEmployeeCard: z.boolean().optional().default(false),
    phone: phoneSchema.optional().nullable(),
  })
  .refine((v) => !(v.employeeId && v.createEmployeeCard), {
    message: 'Mevcut karta bağlayın ya da yeni kart açın; ikisi birden olmaz.',
    path: ['createEmployeeCard'],
  });
/** A manager sets a new password for a username profile (it has no e-mail for a reset link). */
export const setUserPasswordSchema = z.object({ password: passwordSchema });
export const updateUserSchema = z.object({
  fullName: z.string().trim().min(2).max(160).optional(),
  status: z.enum(['active', 'disabled']).optional(),
});
export const setUserRolesSchema = z.object({
  assignments: z.array(roleAssignmentSchema).min(1).max(20),
});

export const roleKeySchema = z
  .string()
  .trim()
  .min(2)
  .max(64)
  .regex(/^[a-z][a-z0-9_]*$/, 'Küçük harf, rakam ve alt çizgi');
export const roleCreateSchema = z.object({
  key: roleKeySchema,
  name: z.string().trim().min(2).max(80),
  description: optionalText(500),
  permissions: z.array(z.string().max(64)).max(100),
});
export const roleUpdateSchema = roleCreateSchema.omit({ key: true }).partial();

export const auditLogQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
  entityType: z.string().max(64).optional(),
  action: z.string().max(80).optional(),
});

// --- Platform -----------------------------------------------------------------

export const platformTenantCreateSchema = z.object({
  name: z.string().trim().min(2).max(160),
  slug: slugSchema,
  legalName: optionalText(200),
  planCode: z.string().min(1).max(32),
  /**
   * Trial length in days. 0 starts the paid package right away (active subscription for one
   * billing period); omitted uses the package's own trial length.
   */
  trialDays: z
    .number()
    .int()
    .min(0, 'Deneme süresi 0–90 gün olmalı.')
    .max(90, 'Deneme süresi 0–90 gün olmalı.')
    .optional(),
  billingCycle: z.enum(['monthly', 'yearly']).default('monthly'),
  owner: z.object({ email: emailSchema, fullName: z.string().trim().min(2).max(160) }),
  branch: z.object({ name: z.string().trim().min(2).max(120), slug: slugSchema }),
});
export const suspendTenantSchema = z.object({ reason: z.string().trim().min(3).max(500) });
