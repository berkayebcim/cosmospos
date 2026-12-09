
-- CreateEnum
CREATE TYPE "SupplierTransactionType" AS ENUM ('invoice', 'payment');

-- CreateTable
CREATE TABLE "inventory_nutrition" (
    "inventory_item_id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "energy_kcal" DECIMAL(8,2),
    "protein_g" DECIMAL(8,2),
    "carbohydrate_g" DECIMAL(8,2),
    "fat_g" DECIMAL(8,2),
    "saturated_fat_g" DECIMAL(8,2),
    "sugar_g" DECIMAL(8,2),
    "fiber_g" DECIMAL(8,2),
    "salt_g" DECIMAL(8,2),
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "inventory_nutrition_pkey" PRIMARY KEY ("inventory_item_id")
);

-- CreateTable
CREATE TABLE "inventory_item_allergens" (
    "inventory_item_id" UUID NOT NULL,
    "allergen_id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "presence" "AllergenPresence" NOT NULL DEFAULT 'contains',

    CONSTRAINT "inventory_item_allergens_pkey" PRIMARY KEY ("inventory_item_id","allergen_id")
);

-- CreateTable
CREATE TABLE "supplier_transactions" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "branch_id" UUID,
    "type" "SupplierTransactionType" NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "occurred_on" DATE NOT NULL,
    "due_on" DATE,
    "method" "PaymentMethod",
    "reference" VARCHAR(80),
    "description" VARCHAR(280) NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voided_at" TIMESTAMPTZ(3),
    "voided_by_id" UUID,
    "void_reason" VARCHAR(280),

    CONSTRAINT "supplier_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "inventory_nutrition_tenant_id_idx" ON "inventory_nutrition"("tenant_id");

-- CreateIndex
CREATE INDEX "inventory_item_allergens_tenant_id_idx" ON "inventory_item_allergens"("tenant_id");

-- CreateIndex
CREATE INDEX "supplier_transactions_tenant_id_supplier_id_occurred_on_idx" ON "supplier_transactions"("tenant_id", "supplier_id", "occurred_on");

-- AddForeignKey
ALTER TABLE "inventory_nutrition" ADD CONSTRAINT "inventory_nutrition_inventory_item_id_fkey" FOREIGN KEY ("inventory_item_id") REFERENCES "inventory_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_item_allergens" ADD CONSTRAINT "inventory_item_allergens_inventory_item_id_fkey" FOREIGN KEY ("inventory_item_id") REFERENCES "inventory_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_item_allergens" ADD CONSTRAINT "inventory_item_allergens_allergen_id_fkey" FOREIGN KEY ("allergen_id") REFERENCES "allergens"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_transactions" ADD CONSTRAINT "supplier_transactions_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "supplier_transactions" ADD CONSTRAINT "supplier_transactions_amount_positive"
  CHECK (amount_minor > 0);
ALTER TABLE "supplier_transactions" ADD CONSTRAINT "supplier_transactions_void_complete"
  CHECK ((voided_at IS NULL) = (void_reason IS NULL));
ALTER TABLE "supplier_transactions" ADD CONSTRAINT "supplier_transactions_method_only_payment"
  CHECK (type = 'payment' OR method IS NULL);

-- Financial records: never deleted, only voided.
CREATE TRIGGER supplier_transactions_no_delete BEFORE DELETE ON supplier_transactions
  FOR EACH ROW EXECUTE FUNCTION cosmospos_forbid_delete();

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['inventory_nutrition', 'inventory_item_allergens', 'supplier_transactions'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (cosmospos_rls_bypass() OR tenant_id = cosmospos_current_tenant()) WITH CHECK (cosmospos_rls_bypass() OR tenant_id = cosmospos_current_tenant())',
      t
    );
  END LOOP;
END
$$;
