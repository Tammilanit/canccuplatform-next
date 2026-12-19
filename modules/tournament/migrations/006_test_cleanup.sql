-- The dev-only test-run cleanup's ledger (#1034, contracts/tournament.md, Dev only): the run's
-- scope, written before anything is removed, so a rerun after a crash still finds what the other
-- modules hold after the Test Cup's own rows are gone. `finished_at` is set once the residue check
-- says clean. Kept by design, like the audit rows: it is how a second cleanup stays a no-op.
CREATE TABLE tournament_test_cleanups (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  tournament_id text NOT NULL,
  scope jsonb NOT NULL,
  started_at timestamptz NOT NULL,
  finished_at timestamptz,
  PRIMARY KEY (tenant_id, tournament_id)
);
ALTER TABLE tournament_test_cleanups ENABLE ROW LEVEL SECURITY;
ALTER TABLE tournament_test_cleanups FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON tournament_test_cleanups USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));
GRANT SELECT, INSERT, UPDATE, DELETE ON tournament_test_cleanups TO lanstage_tournament_app;
