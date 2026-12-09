#!/usr/bin/env node
/**
 * Local PostgreSQL 18 for machines without Docker.
 * Uses real PostgreSQL binaries shipped by the `embedded-postgres` package.
 * Data persists in ./.data/postgres. Stop with Ctrl+C.
 *
 * With Docker available, prefer: docker compose -f infra/docker/docker-compose.yml up -d postgres
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const databaseDir = path.join(root, '.data', 'postgres');
const port = Number(process.env.DEV_DB_PORT ?? 5433);
const user = process.env.DEV_DB_USER ?? 'cosmospos';
const password = process.env.DEV_DB_PASSWORD ?? 'cosmospos_dev_only';
const databases = ['cosmospos', 'cosmospos_test', 'cosmospos_shadow'];

const pg = new EmbeddedPostgres({
  databaseDir,
  port,
  user,
  password,
  persistent: true,
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
  onLog: () => {},
});

const fresh = !existsSync(path.join(databaseDir, 'PG_VERSION'));
if (fresh) {
  console.log(`[dev-db] initialising cluster in ${databaseDir}`);
  await pg.initialise();
}
await pg.start();

const client = pg.getPgClient('postgres', 'localhost');
await client.connect();
for (const name of databases) {
  const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
  if (!rowCount) {
    await pg.createDatabase(name);
    console.log(`[dev-db] created database ${name}`);
  }
}
// Runtime role: not superuser, not owner, subject to row level security.
const appRole = process.env.DEV_DB_APP_USER ?? 'cosmospos_app';
const appPassword = process.env.DEV_DB_APP_PASSWORD ?? 'cosmospos_app_dev_only';
const roleExists = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [appRole]);
if (!roleExists.rowCount) {
  await client.query(
    `CREATE ROLE ${appRole} LOGIN PASSWORD '${appPassword.replace(/'/g, "''")}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`,
  );
  console.log(`[dev-db] created runtime role ${appRole}`);
}
const { rows } = await client.query('SHOW server_version');
await client.end();

console.log(`[dev-db] PostgreSQL ${rows[0].server_version} ready on localhost:${port}`);
console.log(`[dev-db] DATABASE_URL=postgresql://${user}:***@localhost:${port}/cosmospos`);

let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  console.log('\n[dev-db] stopping…');
  await pg.stop();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
// Keep the process alive.
setInterval(() => {}, 1 << 30);
