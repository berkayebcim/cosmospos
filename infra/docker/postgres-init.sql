-- Local development only. Production roles are created by the platform team.
-- Separate databases for integration tests and Prisma's shadow database.
CREATE DATABASE orbitora_test OWNER orbitora;
CREATE DATABASE orbitora_shadow OWNER orbitora;

-- Runtime role: not owner, not superuser, subject to row level security.
CREATE ROLE orbitora_app LOGIN PASSWORD 'orbitora_app_dev_only' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
