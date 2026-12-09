-- Defense in depth: the `tenants` table has no tenant_id column, so the generic
-- policy loop in *_row_level_security did not cover it. A tenant context may
-- only see its own row; platform work runs in system (bypass) context.
ALTER TABLE "tenants" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "tenants";
CREATE POLICY tenant_isolation ON "tenants"
  USING (cosmospos_rls_bypass() OR id = cosmospos_current_tenant())
  WITH CHECK (cosmospos_rls_bypass() OR id = cosmospos_current_tenant());
