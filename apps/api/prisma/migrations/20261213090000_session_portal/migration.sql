-- Staff logins: a session remembers whether it was opened from the management
-- panel or the waiter / kitchen screen; staff sessions get only their permissions.
ALTER TABLE "sessions" ADD COLUMN "portal" VARCHAR(16) NOT NULL DEFAULT 'management';
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_portal_check"
  CHECK ("portal" IN ('management', 'waiter', 'kitchen'));
