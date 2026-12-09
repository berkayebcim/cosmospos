import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';
import { loadApiEnv } from '../src/config/env.js';
import { createPrismaClient } from '../src/prisma/create-prisma-client.js';

export function testDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL is required');
  return url;
}

/** Runtime role connection (subject to RLS), as used by the API itself. */
export function testAppDatabaseUrl(): string {
  const url = process.env.TEST_APP_DATABASE_URL;
  if (!url) throw new Error('TEST_APP_DATABASE_URL is required');
  return url;
}

export async function createTestApp(
  overrides: Record<string, string> = {},
): Promise<INestApplication> {
  const env = loadApiEnv({
    DATABASE_URL: testAppDatabaseUrl(),
    NODE_ENV: 'test',
    CORS_ORIGINS: 'http://localhost:3000',
    SWAGGER_ENABLED: 'true',
    LOG_LEVEL: 'error',
    // Suites send a distinct X-Forwarded-For per scenario so per-IP limits
    // are exercised deliberately, not by accident.
    TRUST_PROXY: 'true',
    RATE_LIMIT_GLOBAL_PER_MINUTE: '100000',
    RATE_LIMIT_IP_PER_MINUTE: '100000',
    REDIS_URL: '',
    ...overrides,
  });
  const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(env)] }).compile();
  const app = moduleRef.createNestApplication({ logger: ['error'], rawBody: true });
  configureApp(app, env);
  await app.init();
  return app;
}

/** Owner connection (bypasses RLS) for arranging and asserting test data. */
export function createTestPrisma() {
  return createPrismaClient({ connectionString: testDatabaseUrl() });
}
