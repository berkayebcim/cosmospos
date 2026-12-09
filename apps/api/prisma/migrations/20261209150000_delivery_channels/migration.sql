
-- CreateEnum
CREATE TYPE "DeliveryProvider" AS ENUM ('yemeksepeti', 'getir', 'trendyol', 'migros');

-- CreateEnum
CREATE TYPE "DeliveryOutboxStatus" AS ENUM ('waiting_adapter', 'pending', 'sent', 'failed');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "OrderSource" ADD VALUE 'yemeksepeti';
ALTER TYPE "OrderSource" ADD VALUE 'getir';
ALTER TYPE "OrderSource" ADD VALUE 'trendyol';
ALTER TYPE "OrderSource" ADD VALUE 'migros';

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "channel_id" UUID,
ADD COLUMN     "delivery_info" JSONB,
ADD COLUMN     "external_order_id" VARCHAR(120),
ADD COLUMN     "external_total_minor" INTEGER;

-- CreateTable
CREATE TABLE "delivery_channels" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "provider" "DeliveryProvider" NOT NULL,
    "external_store_id" VARCHAR(120) NOT NULL,
    "status" "IntegrationStatus" NOT NULL DEFAULT 'pending',
    "auto_accept" BOOLEAN NOT NULL DEFAULT false,
    "commission_bps" INTEGER NOT NULL DEFAULT 0,
    "encrypted_credentials" BYTEA,
    "encrypted_webhook_secret" BYTEA NOT NULL,
    "last_order_at" TIMESTAMPTZ(3),
    "last_error" VARCHAR(500),
    "last_error_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "delivery_channels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delivery_product_maps" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "channel_id" UUID NOT NULL,
    "external_code" VARCHAR(120) NOT NULL,
    "product_id" UUID NOT NULL,
    "variant_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "delivery_product_maps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delivery_outbox" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "channel_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "action" VARCHAR(30) NOT NULL,
    "status" "DeliveryOutboxStatus" NOT NULL DEFAULT 'waiting_adapter',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(3),

    CONSTRAINT "delivery_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "delivery_channels_tenant_id_idx" ON "delivery_channels"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_channels_branch_id_provider_key" ON "delivery_channels"("branch_id", "provider");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_product_maps_channel_id_external_code_key" ON "delivery_product_maps"("channel_id", "external_code");

-- CreateIndex
CREATE INDEX "delivery_outbox_status_created_at_idx" ON "delivery_outbox"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_outbox_order_id_action_key" ON "delivery_outbox"("order_id", "action");

-- CreateIndex
CREATE UNIQUE INDEX "orders_channel_id_external_order_id_key" ON "orders"("channel_id", "external_order_id");

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "delivery_channels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_channels" ADD CONSTRAINT "delivery_channels_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_channels" ADD CONSTRAINT "delivery_channels_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_product_maps" ADD CONSTRAINT "delivery_product_maps_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "delivery_channels"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_product_maps" ADD CONSTRAINT "delivery_product_maps_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_outbox" ADD CONSTRAINT "delivery_outbox_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "delivery_channels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_outbox" ADD CONSTRAINT "delivery_outbox_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- A platform order always carries its platform order number (and vice versa).
ALTER TABLE "orders" ADD CONSTRAINT "orders_channel_external_pair"
  CHECK ((channel_id IS NULL) = (external_order_id IS NULL));
ALTER TABLE "delivery_channels" ADD CONSTRAINT "delivery_channels_commission_range"
  CHECK (commission_bps >= 0 AND commission_bps <= 10000);

-- Status updates owed to platforms are an audit trail: never deleted.
CREATE TRIGGER delivery_outbox_no_delete BEFORE DELETE ON delivery_outbox
  FOR EACH ROW EXECUTE FUNCTION cosmospos_forbid_delete();

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['delivery_channels', 'delivery_product_maps', 'delivery_outbox'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (cosmospos_rls_bypass() OR tenant_id = cosmospos_current_tenant()) WITH CHECK (cosmospos_rls_bypass() OR tenant_id = cosmospos_current_tenant())',
      t
    );
  END LOOP;
END
$$;
