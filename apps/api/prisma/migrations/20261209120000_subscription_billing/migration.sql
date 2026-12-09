
-- CreateEnum
CREATE TYPE "PlanChangeStatus" AS ENUM ('pending', 'approved', 'rejected', 'cancelled');

-- AlterTable
ALTER TABLE "subscription_invoices" ADD COLUMN     "created_by_id" UUID,
ADD COLUMN     "note" VARCHAR(280),
ADD COLUMN     "payment_method" VARCHAR(40);

-- CreateTable
CREATE TABLE "plan_change_requests" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "subscription_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "billing_cycle" "BillingCycle" NOT NULL,
    "note" VARCHAR(500),
    "status" "PlanChangeStatus" NOT NULL DEFAULT 'pending',
    "requested_by_id" UUID NOT NULL,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "decision_note" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plan_change_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "plan_change_requests_status_created_at_idx" ON "plan_change_requests"("status", "created_at");

-- CreateIndex
CREATE INDEX "plan_change_requests_tenant_id_created_at_idx" ON "plan_change_requests"("tenant_id", "created_at");

-- AddForeignKey
ALTER TABLE "plan_change_requests" ADD CONSTRAINT "plan_change_requests_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_change_requests" ADD CONSTRAINT "plan_change_requests_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_change_requests" ADD CONSTRAINT "plan_change_requests_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- One open plan-change request per tenant.
CREATE UNIQUE INDEX "plan_change_requests_one_pending" ON "plan_change_requests"("tenant_id") WHERE "status" = 'pending';

-- Invoice integrity (amount check and no-delete trigger exist since the integrity migration):
-- a paid invoice records when it was paid.
ALTER TABLE "subscription_invoices"
  ADD CONSTRAINT "subscription_invoices_paid_at" CHECK ((status = 'paid') = (paid_at IS NOT NULL));

CREATE TRIGGER plan_change_requests_no_delete BEFORE DELETE ON plan_change_requests
  FOR EACH ROW EXECUTE FUNCTION cosmospos_forbid_delete();

ALTER TABLE "plan_change_requests" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "plan_change_requests"
  USING (cosmospos_rls_bypass() OR tenant_id = cosmospos_current_tenant())
  WITH CHECK (cosmospos_rls_bypass() OR tenant_id = cosmospos_current_tenant());
