-- Stock movements: one row per (correlation, branch, item, type).
-- * Manual movements carry the client's idempotency key as correlation_id, so a
--   retried request cannot post the same delivery / waste / count twice.
-- * A transfer's two legs share one correlation_id (different branches/types).
-- * A sale reversal points at the sale it cancels, so it can happen only once.
CREATE UNIQUE INDEX stock_movements_correlation_once
  ON stock_movements (correlation_id, branch_id, inventory_item_id, type)
  WHERE correlation_id IS NOT NULL;

-- Minimum level is never negative; balances may go negative (sales are never
-- blocked by an out-of-date stock count) and are flagged as "out" instead.
ALTER TABLE inventory_stocks ADD CONSTRAINT inventory_stocks_minimum_non_negative CHECK (minimum_quantity >= 0);
ALTER TABLE inventory_items ADD CONSTRAINT inventory_items_cost_non_negative CHECK (unit_cost_minor >= 0);
