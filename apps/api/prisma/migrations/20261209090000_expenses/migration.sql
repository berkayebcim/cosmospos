-- CreateEnum
CREATE TYPE "ExpenseCategory" AS ENUM ('rent', 'utilities', 'salary', 'supplies', 'marketing', 'maintenance', 'tax', 'fees', 'other');

-- CreateTable
CREATE TABLE "expenses" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID,
    "category" "ExpenseCategory" NOT NULL,
    "description" VARCHAR(280) NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "incurred_on" DATE NOT NULL,
    "supplier_id" UUID,
    "reference" VARCHAR(80),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voided_at" TIMESTAMPTZ(3),
    "voided_by_id" UUID,
    "void_reason" VARCHAR(280),

    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "expenses_tenant_id_incurred_on_idx" ON "expenses"("tenant_id", "incurred_on");

-- CreateIndex
CREATE INDEX "expenses_branch_id_incurred_on_idx" ON "expenses"("branch_id", "incurred_on");

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Integrity: positive amounts; a void always has its reason and time.
ALTER TABLE expenses ADD CONSTRAINT expenses_amount_positive CHECK (amount_minor > 0);
ALTER TABLE expenses ADD CONSTRAINT expenses_void_complete
  CHECK ((voided_at IS NULL) = (void_reason IS NULL));

-- Financial record: rows may be voided but never deleted.
CREATE TRIGGER expenses_no_delete BEFORE DELETE ON expenses
  FOR EACH ROW EXECUTE FUNCTION cosmospos_forbid_delete();

-- Tenant isolation (same policy as every tenant table).
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON expenses
  USING (cosmospos_rls_bypass() OR tenant_id = cosmospos_current_tenant())
  WITH CHECK (cosmospos_rls_bypass() OR tenant_id = cosmospos_current_tenant());
