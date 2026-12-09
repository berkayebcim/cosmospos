import { z } from 'zod';
import { emailSchema, phoneSchema } from './common';

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

export const DEMO_REQUEST_STATUSES = ['new', 'contacted', 'qualified', 'closed'] as const;

export const demoRequestSchema = z.object({
  fullName: z.string().trim().min(2, 'Adınızı yazın.').max(120),
  companyName: z.string().trim().min(2, 'İşletme adını yazın.').max(160),
  email: emailSchema,
  phone: z
    .union([phoneSchema, z.literal('')])
    .nullish()
    .transform((v) => (v ? v : null)),
  branchCount: z
    .number()
    .int()
    .min(1)
    .max(500)
    .nullish()
    .transform((v) => v ?? null),
  message: optText(2000),
  kvkkConsent: z.literal(true, 'Aydınlatma metnini onaylayın.'),
  /** Honeypot: hidden from people, filled by bots. */
  website: z.string().max(200).optional(),
});
export type DemoRequestInput = z.infer<typeof demoRequestSchema>;

export const demoRequestQuerySchema = z.object({
  status: z.enum(DEMO_REQUEST_STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const demoRequestUpdateSchema = z.object({
  status: z.enum(DEMO_REQUEST_STATUSES),
});
