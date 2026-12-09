import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';

/**
 * The adapter sends and reads timestamps without an offset, so it is only correct on a UTC
 * session; on a server set to another zone every stored time would be shifted.
 */
export const UTC_SESSION = '-c TimeZone=UTC';

export interface CreatePrismaClientOptions {
  connectionString: string;
  log?: boolean;
}

/** Prisma 7 uses driver adapters: queries go through node-postgres (`pg`). */
export function createPrismaClient({ connectionString, log = false }: CreatePrismaClientOptions) {
  const adapter = new PrismaPg({ connectionString, options: UTC_SESSION });
  return new PrismaClient({
    adapter,
    log: log ? ['query', 'warn', 'error'] : ['warn', 'error'],
  });
}

export type CosmosPosPrismaClient = ReturnType<typeof createPrismaClient>;
