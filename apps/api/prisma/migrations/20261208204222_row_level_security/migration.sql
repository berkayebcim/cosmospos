-- CosmosPos row level security (defense in depth for tenant isolation).
--
-- The application connects as `cosmospos_app` (not owner, not superuser,
-- NOBYPASSRLS). Every tenant-scoped request runs inside a transaction that
-- sets `app.tenant_id`; system work (login lookup, platform admin, seed jobs)
-- sets `app.bypass_rls = 'on'`. Without either setting, tenant tables return
-- no rows (fail closed).
--
-- RLS is ENABLED but not FORCED, so the owner/migrator role used by
-- migrations and the seed is unaffected.
--
-- Child tables without a tenant_id column (order_item_modifiers, check_items,
-- kitchen_ticket_items, recipe_items, ...) are only reachable through their
-- tenant-scoped parent in application code; RLS covers the parent rows.

-- 1. Runtime role. Created NOLOGIN if missing; operators set LOGIN + password
--    out of band (infra/scripts/dev-db.mjs does this for local development).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cosmospos_app') THEN
    CREATE ROLE cosmospos_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO cosmospos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO cosmospos_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO cosmospos_app;
-- Prisma's shadow database has no migrations table, hence the guard.
DO $$
BEGIN
  IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
    REVOKE ALL ON TABLE public._prisma_migrations FROM cosmospos_app;
  END IF;
END
$$;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO cosmospos_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO cosmospos_app;

-- 2. Helper functions. NULLIF guards against the empty string a reverted
--    transaction-local setting leaves behind on a pooled connection.
CREATE OR REPLACE FUNCTION cosmospos_current_tenant() RETURNS uuid
  LANGUAGE sql STABLE AS
$$ SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid $$;

CREATE OR REPLACE FUNCTION cosmospos_rls_bypass() RETURNS boolean
  LANGUAGE sql STABLE AS
$$ SELECT coalesce(current_setting('app.bypass_rls', true), '') = 'on' $$;

-- 3. Policies on every table whose tenant_id is NOT NULL.
DO $$
DECLARE
  t text;
BEGIN
  FOR t IN
    SELECT c.table_name
    FROM information_schema.columns c
    JOIN information_schema.tables tb
      ON tb.table_schema = c.table_schema AND tb.table_name = c.table_name
    WHERE c.table_schema = 'public'
      AND c.column_name = 'tenant_id'
      AND c.is_nullable = 'NO'
      AND tb.table_type = 'BASE TABLE'
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (cosmospos_rls_bypass() OR tenant_id = cosmospos_current_tenant()) WITH CHECK (cosmospos_rls_bypass() OR tenant_id = cosmospos_current_tenant())',
      t
    );
  END LOOP;
END
$$;

-- 4. Nullable tenant_id tables.
-- users / audit_logs / notifications / files: NULL tenant rows belong to the
-- platform and are only visible in system (bypass) context.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['users', 'audit_logs', 'notifications', 'files'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (cosmospos_rls_bypass() OR tenant_id = cosmospos_current_tenant()) WITH CHECK (cosmospos_rls_bypass() OR tenant_id = cosmospos_current_tenant())',
      t
    );
  END LOOP;
END
$$;

-- roles: system roles (tenant_id IS NULL) are readable by every tenant but
-- can only be written in system context.
ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON roles;
CREATE POLICY tenant_isolation ON roles
  USING (cosmospos_rls_bypass() OR tenant_id IS NULL OR tenant_id = cosmospos_current_tenant())
  WITH CHECK (cosmospos_rls_bypass() OR tenant_id = cosmospos_current_tenant());
