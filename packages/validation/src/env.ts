import { z } from 'zod';

const booleanString = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

/**
 * API runtime environment. The API refuses to boot if this fails, so
 * misconfiguration is caught at startup instead of at first request.
 */
export const apiEnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    API_GLOBAL_PREFIX: z.string().default('api/v1'),
    DATABASE_URL: z
      .string()
      .min(1)
      .refine((v) => v.startsWith('postgresql://') || v.startsWith('postgres://'), {
        message: 'DATABASE_URL must be a PostgreSQL connection string',
      }),
    REDIS_URL: z.string().optional(),
    CORS_ORIGINS: z
      .string()
      .default('http://localhost:3000')
      .transform((v) =>
        v
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    SWAGGER_ENABLED: booleanString.default(true),
    /** HS256 signing key for 15-minute access tokens. */
    JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
    /** 32 random bytes (base64). AES-256-GCM key for TOTP secrets and credentials. */
    DATA_ENCRYPTION_KEY: z.string().refine((v) => Buffer.from(v, 'base64').length === 32, {
      message: 'DATA_ENCRYPTION_KEY must be 32 bytes encoded as base64',
    }),
    /** Public web origin used to build invitation and password reset links. */
    APP_PUBLIC_URL: z.url().default('http://localhost:3000'),
    /** Public origin of this API: payment providers and delivery platforms call back here. */
    API_PUBLIC_URL: z.url().default('http://localhost:4000'),
    /** Secure flag on the refresh cookie. Must be true in production (HTTPS). */
    COOKIE_SECURE: booleanString.default(false),
    /** Trust X-Forwarded-For from one proxy hop (load balancer) for client IPs. */
    TRUST_PROXY: booleanString.default(false),
    /** Requests per minute per IP; every device in a restaurant shares one address. */
    RATE_LIMIT_IP_PER_MINUTE: z.coerce.number().int().min(10).default(3000),
    /** Requests per minute per signed-in session or QR table (per IP when neither is known). */
    RATE_LIMIT_GLOBAL_PER_MINUTE: z.coerce.number().int().min(10).default(300),
    /** Uploaded files: `local` (development/test only) or S3-compatible object storage. */
    STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
    STORAGE_LOCAL_DIR: z.string().default('.data/uploads'),
    S3_ENDPOINT: z.string().optional(),
    S3_REGION: z.string().optional(),
    S3_BUCKET: z.string().optional(),
    S3_ACCESS_KEY_ID: z.string().optional(),
    S3_SECRET_ACCESS_KEY: z.string().optional(),
    /**
     * Outgoing mail over any SMTP provider, e.g. smtps://user:pass@smtp.example.com:465.
     * Unset: invitation and reset links are shown to the person who creates them instead.
     */
    SMTP_URL: z
      .string()
      .regex(/^smtps?:\/\//, 'SMTP_URL must start with smtp:// or smtps://')
      .optional(),
    /** Sender, e.g. "CosmosPos <no-reply@example.com>"; required with SMTP_URL. */
    MAIL_FROM: z.string().min(3).optional(),
    SENTRY_DSN: z.string().optional(),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'log', 'debug', 'verbose']).default('log'),
  })
  .superRefine((env, ctx) => {
    if (env.STORAGE_DRIVER === 's3') {
      for (const key of [
        'S3_REGION',
        'S3_BUCKET',
        'S3_ACCESS_KEY_ID',
        'S3_SECRET_ACCESS_KEY',
      ] as const) {
        if (!env[key])
          ctx.addIssue({ code: 'custom', message: `${key} is required when STORAGE_DRIVER=s3` });
      }
    }
    if (env.SMTP_URL && !env.MAIL_FROM) {
      ctx.addIssue({ code: 'custom', message: 'MAIL_FROM is required when SMTP_URL is set' });
    }
    if (env.NODE_ENV === 'production') {
      if (!env.COOKIE_SECURE) {
        ctx.addIssue({ code: 'custom', message: 'COOKIE_SECURE must be true in production' });
      }
      if (!env.REDIS_URL) {
        ctx.addIssue({
          code: 'custom',
          message: 'REDIS_URL is required in production (shared rate limiting)',
        });
      }
      if (env.STORAGE_DRIVER !== 's3') {
        ctx.addIssue({ code: 'custom', message: 'STORAGE_DRIVER must be s3 in production' });
      }
      if (env.CORS_ORIGINS.some((o) => o === '*')) {
        ctx.addIssue({ code: 'custom', message: 'Wildcard CORS is not allowed in production' });
      }
    }
  });

export type ApiEnv = z.infer<typeof apiEnvSchema>;

export function parseApiEnv(source: Record<string, string | undefined>): ApiEnv {
  // `KEY=` in a .env file means "not set", not "empty string".
  const cleaned = Object.fromEntries(
    Object.entries(source).filter(([, v]) => v !== undefined && v !== ''),
  );
  const result = apiEnvSchema.safeParse(cleaned);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return result.data;
}
