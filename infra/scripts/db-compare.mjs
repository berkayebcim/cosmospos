/**
 * Compares two databases: row counts of every table, money totals and the safety
 * rules (RLS policies, triggers, constraints) that a restore must not lose.
 */
import pg from 'pg';

const MONEY = [
  ['payments', 'amount_minor'],
  ['refunds', 'amount_minor'],
  ['orders', 'total_minor'],
  ['expenses', 'amount_minor'],
  ['supplier_transactions', 'amount_minor'],
];

async function fingerprint(url) {
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  try {
    const out = {};
    // One snapshot, so a running application does not skew the counts.
    await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const { rows } = await db.query(
      "SELECT tablename AS t FROM pg_tables WHERE schemaname = 'public' ORDER BY 1",
    );
    for (const { t } of rows) {
      const r = await db.query(`SELECT count(*)::text AS n FROM "${t}"`);
      out[`satır: ${t}`] = r.rows[0].n;
    }
    for (const [t, c] of MONEY) {
      const r = await db.query(`SELECT coalesce(sum("${c}"), 0)::text AS n FROM "${t}"`);
      out[`tutar: ${t}`] = r.rows[0].n;
    }
    const rules = await db.query(`SELECT
      (SELECT count(*) FROM pg_policy)::text AS policies,
      (SELECT count(*) FROM pg_class WHERE relrowsecurity)::text AS rls,
      (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal)::text AS triggers,
      (SELECT count(*) FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
        WHERE n.nspname = 'public')::text AS constraints,
      (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public')::text AS indexes,
      (SELECT count(*) FROM information_schema.role_table_grants
        WHERE table_schema = 'public' AND grantee = 'cosmospos_app')::text AS grants`);
    for (const [k, v] of Object.entries(rules.rows[0])) out[`kural: ${k}`] = v;
    return out;
  } finally {
    await db.end();
  }
}

/** Returns the differences as text; empty means identical. */
export async function compareDatabases(sourceUrl, copyUrl) {
  const [a, b] = [await fingerprint(sourceUrl), await fingerprint(copyUrl)];
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  const differences = [...keys]
    .filter((k) => a[k] !== b[k])
    .map((k) => `${k}: ${a[k] ?? 'yok'} → ${b[k] ?? 'yok'}`);
  return { checked: keys.size, differences };
}
