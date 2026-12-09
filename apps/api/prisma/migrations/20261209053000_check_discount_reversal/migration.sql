-- Discount reversal: check_adjustments is an immutable ledger with positive
-- amounts, so a wrong discount is cancelled by a separate reversal row that
-- points at it (at most one reversal per discount).
ALTER TYPE "CheckAdjustmentType" ADD VALUE 'discount_reversal';

ALTER TABLE "check_adjustments" ADD COLUMN "reverses_id" UUID;

CREATE UNIQUE INDEX "check_adjustments_reverses_id_key" ON "check_adjustments"("reverses_id");

ALTER TABLE "check_adjustments" ADD CONSTRAINT "check_adjustments_reverses_id_fkey"
  FOREIGN KEY ("reverses_id") REFERENCES "check_adjustments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A reversal always names its discount; other rows never do. (type::text: the
-- new enum value cannot be used as a literal in the transaction that adds it.)
ALTER TABLE "check_adjustments" ADD CONSTRAINT "check_adjustments_reversal_target"
  CHECK (("type"::text = 'discount_reversal') = ("reverses_id" IS NOT NULL));
