-- ============================================================================
-- CosmosPos integrity constraints that Prisma schema language cannot express.
-- Keep in sync with docs/database/DATABASE.md §"Veritabanı seviyesinde kurallar".
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Append-only financial & audit tables
-- ---------------------------------------------------------------------------
-- Ledger tables: neither UPDATE nor DELETE is allowed.
-- Record tables: UPDATE allowed (status progression), DELETE forbidden.
-- TRUNCATE is not covered by row triggers; the production application role
-- must not hold TRUNCATE privilege (see docs/security/SECURITY.md).

CREATE OR REPLACE FUNCTION cosmospos_forbid_delete() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'CosmosPos: rows in % are permanent financial/audit records and cannot be deleted', TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END;
$$;

CREATE OR REPLACE FUNCTION cosmospos_forbid_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'CosmosPos: rows in % are immutable ledger entries; write a compensating entry instead', TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END;
$$;

DO $$
DECLARE
  t text;
BEGIN
  -- Immutable ledgers
  FOREACH t IN ARRAY ARRAY[
    'payment_transactions', 'order_status_history', 'stock_movements',
    'audit_logs', 'check_adjustments', 'day_closures'
  ] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION cosmospos_forbid_update()', t || '_no_update', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION cosmospos_forbid_delete()', t || '_no_delete', t);
  END LOOP;

  -- Permanent records (status may change, rows may not disappear)
  FOREACH t IN ARRAY ARRAY[
    'payments', 'refunds', 'subscription_invoices', 'orders', 'order_items',
    'order_item_modifiers', 'checks', 'check_items', 'webhook_events'
  ] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION cosmospos_forbid_delete()', t || '_no_delete', t);
  END LOOP;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Partial unique indexes
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX qr_codes_one_active_per_table
  ON qr_codes (table_id) WHERE status = 'active';

CREATE UNIQUE INDEX table_sessions_one_open_per_table
  ON table_sessions (table_id) WHERE status = 'open';

CREATE UNIQUE INDEX product_variants_one_default
  ON product_variants (product_id) WHERE is_default;

-- Recipes: Prisma's @@unique([product_id, variant_id]) treats NULLs as distinct.
CREATE UNIQUE INDEX recipes_one_generic_per_product
  ON recipes (product_id) WHERE variant_id IS NULL;

-- Roles: system roles have tenant_id NULL; key must still be unique among them.
CREATE UNIQUE INDEX roles_system_key_unique
  ON roles (key) WHERE tenant_id IS NULL;

-- user_roles: tenant-wide grant (branch_id NULL) must also be unique.
CREATE UNIQUE INDEX user_roles_tenant_wide_unique
  ON user_roles (user_id, role_id) WHERE branch_id IS NULL;

-- ---------------------------------------------------------------------------
-- 3. Value checks (money in minor units, tax in bps, quantities)
-- ---------------------------------------------------------------------------
ALTER TABLE users ADD CONSTRAINT users_email_lowercase CHECK (email = lower(email));

ALTER TABLE plans ADD CONSTRAINT plans_prices_non_negative
  CHECK (price_monthly_minor >= 0 AND price_yearly_minor >= 0 AND trial_days >= 0);

ALTER TABLE branches ADD CONSTRAINT branches_tax_rate_range
  CHECK (default_tax_rate_bps BETWEEN 0 AND 10000);

ALTER TABLE tables ADD CONSTRAINT tables_capacity_positive CHECK (capacity > 0 AND number > 0);

ALTER TABLE products ADD CONSTRAINT products_price_non_negative CHECK (base_price_minor >= 0);
ALTER TABLE products ADD CONSTRAINT products_tax_rate_range CHECK (tax_rate_bps BETWEEN 0 AND 10000);
ALTER TABLE products ADD CONSTRAINT products_prep_time_non_negative
  CHECK (prep_time_minutes IS NULL OR prep_time_minutes >= 0);
ALTER TABLE product_variants ADD CONSTRAINT product_variants_price_non_negative CHECK (price_minor >= 0);
ALTER TABLE branch_products ADD CONSTRAINT branch_products_price_non_negative
  CHECK (price_override_minor IS NULL OR price_override_minor >= 0);

ALTER TABLE modifier_groups ADD CONSTRAINT modifier_groups_selection_rules
  CHECK (min_select >= 0 AND (max_select IS NULL OR max_select >= min_select));

ALTER TABLE nutrition_facts ADD CONSTRAINT nutrition_facts_non_negative CHECK (
  coalesce(energy_kcal, 0) >= 0 AND coalesce(protein_g, 0) >= 0 AND
  coalesce(carbohydrate_g, 0) >= 0 AND coalesce(fat_g, 0) >= 0 AND
  coalesce(saturated_fat_g, 0) >= 0 AND coalesce(sugar_g, 0) >= 0 AND
  coalesce(fiber_g, 0) >= 0 AND coalesce(salt_g, 0) >= 0
);

ALTER TABLE orders ADD CONSTRAINT orders_amounts_non_negative CHECK (
  subtotal_minor >= 0 AND discount_minor >= 0 AND tax_minor >= 0 AND total_minor >= 0
);

ALTER TABLE order_items ADD CONSTRAINT order_items_values CHECK (
  quantity > 0 AND unit_price_minor >= 0 AND tax_rate_bps BETWEEN 0 AND 10000 AND
  line_total_minor >= 0 AND line_tax_minor >= 0
);

ALTER TABLE check_items ADD CONSTRAINT check_items_values CHECK (quantity > 0 AND amount_minor >= 0);

ALTER TABLE check_adjustments ADD CONSTRAINT check_adjustments_positive CHECK (amount_minor > 0);

ALTER TABLE checks ADD CONSTRAINT checks_amounts_non_negative CHECK (
  subtotal_minor >= 0 AND discount_minor >= 0 AND service_charge_minor >= 0 AND
  tax_minor >= 0 AND total_minor >= 0 AND paid_minor >= 0 AND tip_minor >= 0 AND refunded_minor >= 0
);

ALTER TABLE payments ADD CONSTRAINT payments_amounts CHECK (
  amount_minor > 0 AND tip_minor >= 0 AND refunded_minor >= 0 AND refunded_minor <= amount_minor + tip_minor
);

ALTER TABLE refunds ADD CONSTRAINT refunds_amount_positive CHECK (amount_minor > 0);

ALTER TABLE subscription_invoices ADD CONSTRAINT subscription_invoices_amounts CHECK (
  subtotal_minor >= 0 AND tax_minor >= 0 AND total_minor = subtotal_minor + tax_minor
);

ALTER TABLE recipe_items ADD CONSTRAINT recipe_items_quantity_positive CHECK (quantity > 0);

ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_quantity_non_zero CHECK (quantity <> 0);

ALTER TABLE shifts ADD CONSTRAINT shifts_time_order CHECK (ends_at > starts_at);

ALTER TABLE files ADD CONSTRAINT files_size_positive CHECK (size_bytes > 0);
