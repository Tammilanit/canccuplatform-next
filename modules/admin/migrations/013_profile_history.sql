-- Additive (#1520): what happened to the event's setup, for the Event profile page's History (the
-- admin control room brief, sheet 09 A, U8 A): each save to the event folder, each load or upload,
-- and each start from the demo, with who and which profile. Per tenant and bound by RLS, as the
-- profile is; the actor is the user id, whose name admin_users holds.

CREATE TABLE IF NOT EXISTS admin_tenant_profile_history (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  id bigint GENERATED ALWAYS AS IDENTITY,
  what text NOT NULL CHECK (what IN ('saved', 'loaded', 'demo')),
  profile_name text NOT NULL,
  actor_user_id text NOT NULL,
  at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);
CREATE INDEX IF NOT EXISTS admin_tenant_profile_history_recent
  ON admin_tenant_profile_history (tenant_id, at DESC);
ALTER TABLE admin_tenant_profile_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_tenant_profile_history FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON admin_tenant_profile_history
  USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''))
  WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

-- A record of what happened: rows are added and read, never changed.
GRANT SELECT, INSERT ON admin_tenant_profile_history TO lanstage_admin_app;
