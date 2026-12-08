import { execSync } from 'node:child_process';
import path from 'node:path';
import { config as loadEnv } from 'dotenv';

/**
 * Integration tests run against a REAL PostgreSQL database (TEST_DATABASE_URL),
 * never the development database.
 *
 * Setup is deliberately NON-destructive: pending migrations are applied with
 * `migrate deploy` and the idempotent seed runs. Suites create uniquely keyed
 * data so they can be re-run against the same database; CI starts from a
 * fresh database service on every run.
 */
export default function setup(): void {
  loadEnv({ path: path.resolve(__dirname, '../../../.env'), quiet: true });
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error(
      'TEST_DATABASE_URL is not set. Start a database (npm run db:start) and copy .env.example to .env.',
    );
  }
  const appUrl = process.env.TEST_APP_DATABASE_URL;
  if (!appUrl) {
    throw new Error(
      'TEST_APP_DATABASE_URL is not set (runtime role used by the API under test; see .env.example).',
    );
  }
  for (const devUrl of [process.env.DATABASE_URL, process.env.DATABASE_MIGRATION_URL]) {
    if (devUrl && (url === devUrl || appUrl === devUrl)) {
      throw new Error('Test database URLs must differ from the development database URLs.');
    }
  }
  // Migrations and seed run as the owner of the TEST database only.
  const env = {
    ...process.env,
    DATABASE_URL: url,
    DATABASE_MIGRATION_URL: url,
    NODE_ENV: 'test',
  };
  const cwd = path.resolve(__dirname, '..');
  execSync('npx prisma migrate deploy', { cwd, env, stdio: 'inherit' });
  execSync('npx prisma db seed', { cwd, env, stdio: 'inherit' });
  process.env.DATABASE_URL = url;
}
