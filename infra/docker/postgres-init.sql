-- Local development only. Production roles are created by the platform team.
-- Separate databases for integration tests and Prisma's shadow database.
CREATE DATABASE cosmospos_test OWNER cosmospos;
CREATE DATABASE cosmospos_shadow OWNER cosmospos;

-- Runtime role: not owner, not superuser, subject to row level security.
CREATE ROLE cosmospos_app LOGIN PASSWORD 'cosmospos_app_dev_only' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
