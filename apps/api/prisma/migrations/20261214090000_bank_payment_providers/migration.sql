-- Bank and institution virtual POS accounts (Garanti BBVA common payment page, Sipay).
ALTER TABLE "payment_accounts" DROP CONSTRAINT "payment_accounts_provider_known";
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_provider_known"
  CHECK (provider IN ('iyzico', 'paytr', 'sipay', 'garanti'));
