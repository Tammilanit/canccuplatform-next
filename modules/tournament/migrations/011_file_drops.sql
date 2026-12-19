-- Files to drop after a commit (#1274): a champions photo replaced or deleted, a picture whose
-- write never committed (due once its grace is over), a score screen that never registered with
-- matches. The upkeep's sweep forgets each in tenants, deletes it and gives its bytes back, again
-- until that is done (src/file-drops.ts); a request never does it inline.
CREATE TABLE tournament_file_drops (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  kind text NOT NULL CHECK (kind IN ('photos', 'screens')),
  file text NOT NULL,
  bytes integer NOT NULL,
  due_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, kind, file)
);
CREATE INDEX tournament_file_drops_due ON tournament_file_drops (tenant_id, due_at);
ALTER TABLE tournament_file_drops ENABLE ROW LEVEL SECURITY;
ALTER TABLE tournament_file_drops FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON tournament_file_drops USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));
GRANT SELECT, INSERT, UPDATE, DELETE ON tournament_file_drops TO lanstage_tournament_app;

-- A score screen is ours first (#1276): `registering` until matches has it, then `saved` (the
-- crew's) or `draft` (a player's).
ALTER TABLE tournament_screens DROP CONSTRAINT tournament_screens_state_check;
ALTER TABLE tournament_screens ADD CONSTRAINT tournament_screens_state_check CHECK (state IN ('registering', 'draft', 'saved', 'discarded'));
