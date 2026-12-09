-- CreateEnum
CREATE TYPE "SupportAccessStatus" AS ENUM ('requested', 'approved', 'rejected', 'revoked', 'cancelled');

-- CreateTable
CREATE TABLE "support_access_grants" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "requested_by_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "duration_hours" INTEGER NOT NULL,
    "status" "SupportAccessStatus" NOT NULL DEFAULT 'requested',
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "decision_note" TEXT,
    "expires_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "last_accessed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "support_access_grants_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "support_access_grants_tenant_id_status_idx" ON "support_access_grants"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "support_access_grants_status_expires_at_idx" ON "support_access_grants"("status", "expires_at");

-- AddForeignKey
ALTER TABLE "support_access_grants" ADD CONSTRAINT "support_access_grants_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Integrity: requested duration 1..72 hours; an approval always carries an expiry.
ALTER TABLE "support_access_grants"
  ADD CONSTRAINT "support_access_grants_duration_chk" CHECK ("duration_hours" BETWEEN 1 AND 72),
  ADD CONSTRAINT "support_access_grants_approved_expiry_chk"
    CHECK ("status" <> 'approved' OR ("expires_at" IS NOT NULL AND "decided_at" IS NOT NULL));

-- At most one open (requested) request per tenant.
CREATE UNIQUE INDEX "support_access_grants_one_open_request"
  ON "support_access_grants" ("tenant_id") WHERE "status" = 'requested';

-- Row level security (same policy as every tenant table, see *_row_level_security).
ALTER TABLE "support_access_grants" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "support_access_grants"
  USING (cosmospos_rls_bypass() OR tenant_id = cosmospos_current_tenant())
  WITH CHECK (cosmospos_rls_bypass() OR tenant_id = cosmospos_current_tenant());
