import path from 'node:path';
import { config as loadEnv } from 'dotenv';
import { defineConfig } from 'prisma/config';

// Single .env at the monorepo root (see docs/deployment/ENVIRONMENT.md).
loadEnv({ path: path.resolve(__dirname, '../../.env'), quiet: true });

// Prisma CLI (migrate, seed) runs as the owner/migrator role, never as the
// runtime role that is subject to row level security.
const databaseUrl = process.env.DATABASE_MIGRATION_URL ?? process.env.DATABASE_URL;
// Only needed for `prisma migrate diff --from-migrations` (CI drift check).
const shadowDatabaseUrl = process.env.SHADOW_DATABASE_URL;

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  // `prisma generate` does not need a database; migrate/seed do.
  ...(databaseUrl
    ? { datasource: { url: databaseUrl, ...(shadowDatabaseUrl ? { shadowDatabaseUrl } : {}) } }
    : {}),
});
