-- The dev reader's table (#1040, contracts/tournament.md, Dev only): what a score screen the test
-- run drew should read as, by the SHA-256 of its stored copy (every upload is re-encoded, so the
-- hash of the file as sent would never match). `reading` NULL: the shot was drawn unreadable.
-- Written only while LANSTAGE_VERSION is dev; the test-run cleanup takes a session's rows.
CREATE TABLE tournament_dev_readings (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  sha256 text NOT NULL,
  session_id text NOT NULL,
  reading jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, sha256)
);
ALTER TABLE tournament_dev_readings ENABLE ROW LEVEL SECURITY;
ALTER TABLE tournament_dev_readings FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON tournament_dev_readings USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));
GRANT SELECT, INSERT, UPDATE, DELETE ON tournament_dev_readings TO lanstage_tournament_app;
