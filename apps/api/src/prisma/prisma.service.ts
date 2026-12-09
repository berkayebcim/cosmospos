import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { UTC_SESSION } from './create-prisma-client.js';
import { PrismaClient, type Prisma } from '../generated/prisma/client.js';
import { API_ENV, type ApiEnv } from '../config/env.js';

export type Tx = Prisma.TransactionClient;

interface TxOptions {
  timeout?: number;
  isolationLevel?: Prisma.TransactionIsolationLevel;
}

/**
 * Database access for the API.
 *
 * The API connects as `cosmospos_app`, which is subject to PostgreSQL row level
 * security. Tenant data is only visible inside `withTenant` (sets
 * `app.tenant_id` for the transaction). `withSystem` bypasses RLS and is
 * reserved for authentication lookups and platform administration.
 * Outside both, tenant tables return no rows.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor(@Inject(API_ENV) env: ApiEnv) {
    super({
      adapter: new PrismaPg({ connectionString: env.DATABASE_URL, options: UTC_SESSION }),
      log:
        env.LOG_LEVEL === 'debug' || env.LOG_LEVEL === 'verbose'
          ? ['query', 'warn', 'error']
          : ['warn', 'error'],
    });
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.$connect();
    } catch (err) {
      this.logger.error(`Database connection failed: ${(err as Error).message}`);
      throw err;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  /** Runs `fn` in a transaction scoped to one tenant (RLS enforced). */
  withTenant<T>(tenantId: string, fn: (tx: Tx) => Promise<T>, options?: TxOptions): Promise<T> {
    return this.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
      return fn(tx);
    }, options);
  }

  /** Runs `fn` with RLS bypassed. Only for auth lookups and platform operations. */
  withSystem<T>(fn: (tx: Tx) => Promise<T>, options?: TxOptions): Promise<T> {
    return this.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'on', true)`;
      return fn(tx);
    }, options);
  }
}
