
-- AlterTable
ALTER TABLE "checks" ADD COLUMN     "customer_id" UUID;

-- AddForeignKey
ALTER TABLE "checks" ADD CONSTRAINT "checks_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;


CREATE INDEX "checks_customer_id_idx" ON "checks"("customer_id") WHERE customer_id IS NOT NULL;
CREATE INDEX "orders_customer_id_idx" ON "orders"("customer_id") WHERE customer_id IS NOT NULL;
