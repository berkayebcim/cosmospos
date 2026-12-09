import { describe, expect, it } from 'vitest';
import {
  parseApiEnv,
  slugSchema,
  taxRateBpsSchema,
  timezoneSchema,
  demoRequestSchema,
  intervalsOverlap,
  openingHoursSchema,
} from './index';

describe('parseApiEnv', () => {
  const base = {
    DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
    JWT_ACCESS_SECRET: 'x'.repeat(48),
    DATA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
  };

  it('applies defaults', () => {
    const env = parseApiEnv(base);
    expect(env.API_PORT).toBe(4000);
    expect(env.NODE_ENV).toBe('development');
    expect(env.CORS_ORIGINS).toEqual(['http://localhost:3000']);
  });

  it('treats empty values from .env files as unset', () => {
    const env = parseApiEnv({ ...base, REDIS_URL: '', API_PORT: '' });
    expect(env.REDIS_URL).toBeUndefined();
    expect(env.API_PORT).toBe(4000);
    expect(() => parseApiEnv({ ...base, JWT_ACCESS_SECRET: '' })).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('fails fast on missing DATABASE_URL', () => {
    expect(() => parseApiEnv({})).toThrow(/DATABASE_URL/);
  });

  it('rejects a malformed encryption key', () => {
    expect(() => parseApiEnv({ ...base, DATA_ENCRYPTION_KEY: 'short' })).toThrow(
      /DATA_ENCRYPTION_KEY/,
    );
  });

  it('enforces secure cookies, Redis and no wildcard CORS in production', () => {
    expect(() => parseApiEnv({ ...base, NODE_ENV: 'production', CORS_ORIGINS: '*' })).toThrow(
      /COOKIE_SECURE[\s\S]*REDIS_URL[\s\S]*Wildcard CORS/,
    );
  });
});

describe('common schemas', () => {
  it('validates slugs', () => {
    expect(slugSchema.safeParse('cosmospos-demo').success).toBe(true);
    expect(slugSchema.safeParse('CosmosPos Demo').success).toBe(false);
    expect(slugSchema.safeParse('-bad-').success).toBe(false);
  });

  it('validates tax rates in basis points', () => {
    expect(taxRateBpsSchema.safeParse(1000).success).toBe(true);
    expect(taxRateBpsSchema.safeParse(10.5).success).toBe(false);
    expect(taxRateBpsSchema.safeParse(20000).success).toBe(false);
  });

  it('validates IANA timezones', () => {
    expect(timezoneSchema.safeParse('Europe/Istanbul').success).toBe(true);
    expect(timezoneSchema.safeParse('Mars/Olympus').success).toBe(false);
  });

  it('requires explicit KVKK consent on demo requests', () => {
    const input = { fullName: 'Ayşe Y', companyName: 'Demo Lokanta', email: 'a@example.com' };
    expect(demoRequestSchema.safeParse({ ...input, kvkkConsent: false }).success).toBe(false);
    expect(demoRequestSchema.safeParse({ ...input, kvkkConsent: true }).success).toBe(true);
  });
});

describe('openingHoursSchema', () => {
  it('accepts split shifts and past-midnight closing', () => {
    expect(
      openingHoursSchema.safeParse({
        mon: [
          { open: '09:00', close: '14:00' },
          { open: '18:00', close: '02:00' },
        ],
      }).success,
    ).toBe(true);
  });
  it('rejects overlapping intervals on the same day', () => {
    expect(
      openingHoursSchema.safeParse({
        mon: [
          { open: '09:00', close: '23:00' },
          { open: '18:00', close: '23:00' },
        ],
      }).success,
    ).toBe(false);
    expect(
      intervalsOverlap([
        { open: '20:00', close: '02:00' },
        { open: '22:00', close: '23:00' },
      ]),
    ).toBe(true);
  });
});
