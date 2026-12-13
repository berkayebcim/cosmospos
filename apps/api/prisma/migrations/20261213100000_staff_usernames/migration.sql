-- Staff profiles created by a manager sign in with a username and have no e-mail.
ALTER TABLE "users" ALTER COLUMN "email" DROP NOT NULL;
ALTER TABLE "users" ADD COLUMN "username" VARCHAR(32);
CREATE UNIQUE INDEX "users_username_key" ON "users"("username");
ALTER TABLE "users"
  ADD CONSTRAINT "users_username_format"
    CHECK ("username" IS NULL OR "username" ~ '^[a-z0-9][a-z0-9._-]{1,30}[a-z0-9]$'),
  ADD CONSTRAINT "users_has_login"
    CHECK ("email" IS NOT NULL OR "username" IS NOT NULL);

-- Sessions no longer come from separate staff login pages: the portal is
-- decided from the account's duty at sign-in. The column stays (it narrows
-- waiter and kitchen sessions); nothing to migrate.
