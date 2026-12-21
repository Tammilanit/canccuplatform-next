-- Additive (#1304): fixes (contracts/admin.md, Fixes).
--
-- Every fix, by a person or by an auto-fix rule, is a row of the fix log; the rules count their
-- tries in it (at most 3 in 30 minutes) and keep their track of each subject, so a new engine
-- continues where the last one stopped. An event's fixes are the event's: per tenant under RLS.
-- The platform's (a part's restart and logs) and the superadmin's rule switches belong to no
-- event: global tables on scripts/tenancy-global-tables.txt.

CREATE TABLE IF NOT EXISTS admin_fixes (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  id text NOT NULL,
  at timestamptz NOT NULL,
  rule text,
  subject text NOT NULL,
  action text NOT NULL,
  actor_user_id text,
  result text NOT NULL,
  body jsonb NOT NULL,
  PRIMARY KEY (tenant_id, id)
);
CREATE INDEX IF NOT EXISTS admin_fixes_recent ON admin_fixes (tenant_id, at DESC);
ALTER TABLE admin_fixes ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_fixes FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON admin_fixes
  USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''))
  WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

CREATE TABLE IF NOT EXISTS admin_fix_tracks (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  rule text NOT NULL,
  subject text NOT NULL,
  body jsonb NOT NULL,
  PRIMARY KEY (tenant_id, rule, subject)
);
ALTER TABLE admin_fix_tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_fix_tracks FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON admin_fix_tracks
  USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''))
  WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

CREATE TABLE IF NOT EXISTS admin_platform_fixes (
  id text PRIMARY KEY,
  at timestamptz NOT NULL,
  rule text,
  subject text NOT NULL,
  action text NOT NULL,
  actor_user_id text,
  result text NOT NULL,
  body jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS admin_platform_fixes_recent ON admin_platform_fixes (at DESC);

CREATE TABLE IF NOT EXISTS admin_platform_fix_tracks (
  rule text NOT NULL,
  subject text NOT NULL,
  body jsonb NOT NULL,
  PRIMARY KEY (rule, subject)
);

-- A rule's switch, or a part's for "Restart a part that is down" (`restart_down_part:<part>`).
CREATE TABLE IF NOT EXISTS admin_platform_fix_switches (
  key text PRIMARY KEY,
  is_on boolean NOT NULL,
  actor_user_id text NOT NULL,
  set_at timestamptz NOT NULL
);

GRANT SELECT, INSERT, UPDATE, DELETE ON admin_fixes, admin_fix_tracks, admin_platform_fixes,
  admin_platform_fix_tracks, admin_platform_fix_switches TO lanstage_admin_app;
