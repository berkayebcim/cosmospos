import { Injectable } from '@nestjs/common';
import type { HealthCheckResult } from '@cosmospos/types';
import { PrismaService } from '../prisma/prisma.service.js';
import { APP_VERSION } from '../common/version.js';

@Injectable()
export class HealthService {
  constructor(private readonly prisma: PrismaService) {}

  async check(): Promise<HealthCheckResult> {
    const started = performance.now();
    let database: HealthCheckResult['checks']['database'];
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      database = { status: 'up', latencyMs: Math.round(performance.now() - started) };
    } catch {
      database = { status: 'down', latencyMs: null };
    }
    return {
      status: database.status === 'up' ? 'ok' : 'degraded',
      service: 'cosmospos-api',
      version: APP_VERSION,
      timestamp: new Date().toISOString(),
      checks: { database },
    };
  }
}
