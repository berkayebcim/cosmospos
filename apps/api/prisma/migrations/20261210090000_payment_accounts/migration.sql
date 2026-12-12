-- CreateTable
CREATE TABLE "payment_accounts" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "provider" VARCHAR(40) NOT NULL,
    "is_sandbox" BOOLEAN NOT NULL DEFAULT false,
    "status" "IntegrationStatus" NOT NULL DEFAULT 'pending',
    "encrypted_credentials" BYTEA NOT NULL,
    "last_error" VARCHAR(500),
    "last_tested_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payment_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payment_accounts_tenant_id_provider_key" ON "payment_accounts"("tenant_id", "provider");

-- AddForeignKey
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_provider_known"
  CHECK (provider IN ('iyzico', 'paytr'));

-- A guest pays through exactly one provider.
CREATE UNIQUE INDEX payment_accounts_one_active_per_tenant
  ON payment_accounts (tenant_id) WHERE status = 'active';

ALTER TABLE payment_accounts ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON payment_accounts
  USING (cosmospos_rls_bypass() OR tenant_id = cosmospos_current_tenant())
  WITH CHECK (cosmospos_rls_bypass() OR tenant_id = cosmospos_current_tenant());
