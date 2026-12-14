-- New-generation cash registers (ÖKC) and the fiscal receipts sent to them.
-- CreateEnum
CREATE TYPE "FiscalReceiptStatus" AS ENUM ('queued', 'sending', 'printed', 'failed', 'unknown');

-- CreateTable
CREATE TABLE "fiscal_devices" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "brand" VARCHAR(40) NOT NULL,
    "model" VARCHAR(60),
    "serial_no" VARCHAR(20) NOT NULL,
    "connection" VARCHAR(10) NOT NULL,
    "departments" JSONB NOT NULL DEFAULT '{}',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "bridge_token_hash" CHAR(64),
    "bridge_token_hint" VARCHAR(8),
    "bridge_version" VARCHAR(60),
    "last_seen_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "fiscal_devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fiscal_receipts" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "check_id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "status" "FiscalReceiptStatus" NOT NULL DEFAULT 'queued',
    "basket" JSONB NOT NULL,
    "total_minor" INTEGER NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "fiscal_no" VARCHAR(40),
    "z_no" VARCHAR(20),
    "error_message" VARCHAR(500),
    "requested_by_id" UUID,
    "resolved_by_id" UUID,
    "claimed_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "fiscal_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_devices_bridge_token_hash_key" ON "fiscal_devices"("bridge_token_hash");

-- CreateIndex
CREATE INDEX "fiscal_devices_tenant_id_branch_id_idx" ON "fiscal_devices"("tenant_id", "branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_devices_tenant_id_serial_no_key" ON "fiscal_devices"("tenant_id", "serial_no");

-- CreateIndex
CREATE INDEX "fiscal_receipts_tenant_id_branch_id_created_at_idx" ON "fiscal_receipts"("tenant_id", "branch_id", "created_at");

-- CreateIndex
CREATE INDEX "fiscal_receipts_device_id_status_idx" ON "fiscal_receipts"("device_id", "status");

-- CreateIndex
CREATE INDEX "fiscal_receipts_check_id_idx" ON "fiscal_receipts"("check_id");

-- AddForeignKey
ALTER TABLE "fiscal_devices" ADD CONSTRAINT "fiscal_devices_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_receipts" ADD CONSTRAINT "fiscal_receipts_check_id_fkey" FOREIGN KEY ("check_id") REFERENCES "checks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_receipts" ADD CONSTRAINT "fiscal_receipts_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "fiscal_devices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "fiscal_devices" ADD CONSTRAINT "fiscal_devices_connection_known"
  CHECK (connection IN ('gmp3', 'tsm'));
ALTER TABLE "fiscal_devices" ADD CONSTRAINT "fiscal_devices_serial_format"
  CHECK (serial_no ~ '^[A-Z0-9]{6,20}$');
ALTER TABLE "fiscal_receipts" ADD CONSTRAINT "fiscal_receipts_total_positive"
  CHECK (total_minor > 0);

-- A check is printed at most once: only a failed attempt may be followed by another.
CREATE UNIQUE INDEX fiscal_receipts_one_live_per_check
  ON fiscal_receipts (check_id) WHERE status <> 'failed';

-- Fiscal receipts are financial records.
CREATE TRIGGER fiscal_receipts_no_delete BEFORE DELETE ON fiscal_receipts
  FOR EACH ROW EXECUTE FUNCTION cosmospos_forbid_delete();

ALTER TABLE fiscal_devices ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON fiscal_devices
  USING (cosmospos_rls_bypass() OR tenant_id = cosmospos_current_tenant())
  WITH CHECK (cosmospos_rls_bypass() OR tenant_id = cosmospos_current_tenant());
ALTER TABLE fiscal_receipts ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON fiscal_receipts
  USING (cosmospos_rls_bypass() OR tenant_id = cosmospos_current_tenant())
  WITH CHECK (cosmospos_rls_bypass() OR tenant_id = cosmospos_current_tenant());
