import { z } from 'zod';
import { emailSchema, idSchema, passwordSchema, slugSchema } from './common';

export const loginSchema = z.object({
  email: emailSchema,
  // Login accepts any non-empty password: policy is enforced when it is set.
  password: z.string().min(1).max(128),
});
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

export const branchCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: slugSchema,
  addressLine: optionalText(300),
  city: optionalText(80),
  district: optionalText(80),
  phone: optionalText(32),
  email: emailSchema.optional().nullable(),
  timezone: z.string().max(64).default('Europe/Istanbul'),
  defaultTaxRateBps: z.number().int().min(0).max(10_000).default(1000),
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
  owner: z.object({ email: emailSchema, fullName: z.string().trim().min(2).max(160) }),
  branch: z.object({ name: z.string().trim().min(2).max(120), slug: slugSchema }),
});
export const suspendTenantSchema = z.object({ reason: z.string().trim().min(3).max(500) });
