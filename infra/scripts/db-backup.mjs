#!/usr/bin/env node
/**
 * PostgreSQL backups (needs pg_dump / pg_restore 18 or newer).
 *
 *   node infra/scripts/db-backup.mjs dump <file>            write a backup
 *   node infra/scripts/db-backup.mjs drill                  dump, restore into a scratch
 *                                                           database, compare, drop it
 *   node infra/scripts/db-backup.mjs compare <url> <url>    compare two databases
 *
 * BACKUP_DATABASE_URL (or DATABASE_MIGRATION_URL) is the owner connection: the runtime
 * role is subject to row level security and would produce an incomplete backup.
 * PG_TOOLS_PREFIX runs the tools elsewhere, e.g. "docker run --rm -i --network host postgres:18-alpine".
 * Backups contain personal data: store them encrypted, with restricted access.
 */
import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, rename, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { config } from 'dotenv';
import pg from 'pg';
import { compareDatabases } from './db-compare.mjs';

config({ quiet: true });
const prefix = (process.env.PG_TOOLS_PREFIX ?? '').split(' ').filter(Boolean);
const [mode, ...args] = process.argv.slice(2);

function source() {
  const url = process.env.BACKUP_DATABASE_URL ?? process.env.DATABASE_MIGRATION_URL;
  if (!url) throw new Error('BACKUP_DATABASE_URL or DATABASE_MIGRATION_URL is required');
  return url;
}
const withDatabase = (url, name) => Object.assign(new URL(url), { pathname: `/${name}` }).href;
/** libpq does not know Prisma's ?schema= parameter. */
const libpq = (url) => Object.assign(new URL(url), { search: '' }).href;

/** Runs a PostgreSQL tool; the connection string goes through the environment, not `ps`. */
async function tool(name, toolArgs, url, { input, output }) {
  const u = new URL(libpq(url));
  const env = {
    PGHOST: u.hostname,
    PGPORT: u.port || '5432',
    PGUSER: decodeURIComponent(u.username),
    PGPASSWORD: decodeURIComponent(u.password),
    PGDATABASE: u.pathname.slice(1),
  };
  const run = prefix.indexOf('run');
  const command =
    run > 0
      ? [
          ...prefix.slice(0, run + 1),
          ...Object.keys(env).flatMap((k) => ['-e', k]),
          ...prefix.slice(run + 1),
          name,
        ]
      : [...prefix, name];
  const child = spawn(command[0], [...command.slice(1), ...toolArgs], {
    env: { ...process.env, ...env },
    stdio: [input ? 'pipe' : 'ignore', output ? 'pipe' : 'inherit', 'inherit'],
  });
  const done = new Promise((resolve, reject) => {
    child.on('error', (e) =>
      reject(
        e.code === 'ENOENT'
          ? new Error(`${name} bulunamadı (PostgreSQL 18 istemci araçları gerekli)`)
          : e,
      ),
    );
    child.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`${name}: çıkış ${code}`)),
    );
  });
  await Promise.all([
    done,
    input ? pipeline(createReadStream(input), child.stdin) : null,
    output ? pipeline(child.stdout, createWriteStream(output, { mode: 0o600 })) : null,
  ]);
}

async function dump(file) {
  // A half-written file must never look like a finished backup.
  const partial = `${file}.partial`;
  try {
    await tool('pg_dump', ['--format=custom', '--compress=6'], source(), { output: partial });
    await rename(partial, file);
  } finally {
    await rm(partial, { force: true });
  }
  console.log(`Yedek yazıldı: ${file} (${((await stat(file)).size / 1024 / 1024).toFixed(1)} MB)`);
}

async function drill() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cosmospos-drill-'));
  const name = `cosmospos_drill_${Date.now()}`;
  const admin = new pg.Client({ connectionString: withDatabase(libpq(source()), 'postgres') });
  await admin.connect();
  try {
    const started = Date.now();
    const file = path.join(dir, 'backup.dump');
    await dump(file);
    await admin.query(`CREATE DATABASE ${name}`);
    const target = withDatabase(libpq(source()), name);
    await tool('pg_restore', ['--exit-on-error', '--dbname', name], target, { input: file });
    console.log(`Geri yükleme: ${((Date.now() - started) / 1000).toFixed(1)} sn (yedek dahil)`);
    await report(libpq(source()), target);
  } finally {
    // Only ever the scratch database created above.
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.end();
    await rm(dir, { recursive: true, force: true });
  }
}

async function report(a, b) {
  const { checked, differences } = await compareDatabases(a, b);
  if (differences.length) {
    console.error(`FARK VAR (${differences.length}/${checked}):\n  ${differences.join('\n  ')}`);
    process.exitCode = 1;
  } else console.log(`Aynı: ${checked} kontrolün tamamı eşleşti.`);
}

try {
  if (mode === 'dump' && args[0]) await dump(args[0]);
  else if (mode === 'drill') await drill();
  else if (mode === 'compare' && args[1]) await report(args[0], args[1]);
  else throw new Error('Kullanım: db-backup.mjs dump <dosya> | drill | compare <url> <url>');
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
}
