import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';

export interface CreatePrismaClientOptions {
  connectionString: string;
  log?: boolean;
}

/** Prisma 7 uses driver adapters: queries go through node-postgres (`pg`). */
export function createPrismaClient({ connectionString, log = false }: CreatePrismaClientOptions) {
  const adapter = new PrismaPg({ connectionString });
  return new PrismaClient({
    adapter,
    log: log ? ['query', 'warn', 'error'] : ['warn', 'error'],
  });
}

export type CosmosPosPrismaClient = ReturnType<typeof createPrismaClient>;
