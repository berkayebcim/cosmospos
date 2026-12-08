import { z } from 'zod';
import { emailSchema, phoneSchema } from './common';

/** Landing page "Ücretsiz Demo Talep Et" form (stored in demo_requests, Phase 13). */
export const demoRequestSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  companyName: z.string().trim().min(2).max(160),
  email: emailSchema,
  phone: phoneSchema.optional(),
  branchCount: z.number().int().min(1).max(1000).optional(),
  message: z.string().trim().max(2000).optional(),
  kvkkConsent: z.literal(true, { error: 'KVKK aydınlatma metnini onaylamanız gerekir' }),
});
export type DemoRequestInput = z.infer<typeof demoRequestSchema>;
