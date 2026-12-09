import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service.js';
import { HealthService } from './health.service.js';

const fakePrisma = (impl: () => Promise<unknown>) =>
  ({ $queryRaw: vi.fn(impl) }) as unknown as PrismaService;

describe('HealthService', () => {
  it('reports ok when the database answers', async () => {
    const result = await new HealthService(fakePrisma(async () => [{ '?column?': 1 }])).check();
    expect(result.status).toBe('ok');
    expect(result.service).toBe('cosmospos-api');
    expect(result.checks.database.status).toBe('up');
    expect(result.checks.database.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('reports degraded without leaking the error when the database is down', async () => {
    const result = await new HealthService(
      fakePrisma(async () => {
        throw new Error('connect ECONNREFUSED 127.0.0.1:5432 password=secret');
      }),
    ).check();
    expect(result.status).toBe('degraded');
    expect(result.checks.database).toEqual({ status: 'down', latencyMs: null });
    expect(JSON.stringify(result)).not.toContain('secret');
  });
});
