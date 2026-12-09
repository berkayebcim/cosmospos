
-- CreateEnum
CREATE TYPE "DisplayMode" AS ENUM ('order_status', 'menu_board');

-- CreateEnum
CREATE TYPE "CampaignKind" AS ENUM ('percent', 'fixed_price');

-- CreateTable
CREATE TABLE "display_screens" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "mode" "DisplayMode" NOT NULL,
    "token" VARCHAR(64) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "message" VARCHAR(280),
    "slide_seconds" INTEGER NOT NULL DEFAULT 12,
    "category_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "last_seen_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "display_screens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campaigns" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID,
    "name" VARCHAR(80) NOT NULL,
    "kind" "CampaignKind" NOT NULL,
    "percent_bps" INTEGER,
    "price_minor" INTEGER,
    "product_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "category_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "days_of_week" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "start_minute" INTEGER,
    "end_minute" INTEGER,
    "starts_on" DATE,
    "ends_on" DATE,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "display_screens_token_key" ON "display_screens"("token");

-- CreateIndex
CREATE INDEX "display_screens_tenant_id_branch_id_idx" ON "display_screens"("tenant_id", "branch_id");

-- CreateIndex
CREATE INDEX "campaigns_tenant_id_is_active_idx" ON "campaigns"("tenant_id", "is_active");

-- AddForeignKey
ALTER TABLE "display_screens" ADD CONSTRAINT "display_screens_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_branch_id_fkey"
  FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_kind_values" CHECK (
  (kind = 'percent' AND percent_bps BETWEEN 1 AND 9000 AND price_minor IS NULL) OR
  (kind = 'fixed_price' AND price_minor >= 0 AND percent_bps IS NULL)
);
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_has_target"
  CHECK (cardinality(product_ids) + cardinality(category_ids) > 0);
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_time_window" CHECK (
  (start_minute IS NULL AND end_minute IS NULL) OR
  (start_minute BETWEEN 0 AND 1439 AND end_minute BETWEEN 0 AND 1440 AND start_minute <> end_minute)
);
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_dates"
  CHECK (starts_on IS NULL OR ends_on IS NULL OR starts_on <= ends_on);
ALTER TABLE "display_screens" ADD CONSTRAINT "display_screens_slide_seconds"
  CHECK (slide_seconds BETWEEN 5 AND 120);

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['display_screens', 'campaigns'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (cosmospos_rls_bypass() OR tenant_id = cosmospos_current_tenant()) WITH CHECK (cosmospos_rls_bypass() OR tenant_id = cosmospos_current_tenant())',
      t
    );
  END LOOP;
END
$$;
