-- Additive: the dev sign-in (#1035, contracts/admin.md, Dev only: sign-in for dev tools). Only a
-- dev server writes these, and only a dev server's admin reads the grants (main.py gives Auth the
-- dev store only while LANSTAGE_VERSION is dev), so a row left here grants nothing elsewhere.
--
-- Global, as admin_sessions is (scripts/tenancy-global-tables.txt): sign-in is not per tenant
-- until the central sign-in host (#52).

-- The test run a dev session belongs to, so the run's revoke ends exactly its sessions.
ALTER TABLE admin_sessions ADD COLUMN IF NOT EXISTS dev_run text;
CREATE INDEX IF NOT EXISTS admin_sessions_dev_run ON admin_sessions (dev_run)
  WHERE dev_run IS NOT NULL;

-- The rights the Test crew holds while its run exists, on top of any role (none: it has no role).
CREATE TABLE IF NOT EXISTS admin_dev_grants (
  user_id text PRIMARY KEY REFERENCES admin_users (id) ON DELETE CASCADE,
  run_id text NOT NULL,
  rights text[] NOT NULL,
  granted_at timestamptz NOT NULL
);

GRANT SELECT, INSERT, UPDATE, DELETE ON admin_dev_grants TO lanstage_admin_app;
