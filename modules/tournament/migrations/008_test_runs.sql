-- The dev-only test run (#1041, contracts/tournament.md, Dev only: the test run): one row per run,
-- which the driver in the module's own process takes `FOR UPDATE SKIP LOCKED` on each tick, so the
-- run outlives the shell that started it, a redeploy and a second replica. `people` holds the
-- sessions admin's dev sign-in minted for the run (dev only, ended by the run's cleanup); `memo`
-- what the simulator did (its sessions, shots and times), so a restart never does a step twice.
CREATE TABLE tournament_test_runs (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  id text NOT NULL,
  tournament_id text NOT NULL,
  scenario text NOT NULL,
  phase text,
  crew text NOT NULL,
  me text,
  speed text NOT NULL,
  state text NOT NULL,
  t0 timestamptz NOT NULL,
  paused_at timestamptz,
  step int NOT NULL DEFAULT 0,
  step_fails int NOT NULL DEFAULT 0,
  next_requested boolean NOT NULL DEFAULT false,
  error text,
  seen text[] NOT NULL DEFAULT '{}',
  people jsonb NOT NULL,
  memo jsonb NOT NULL DEFAULT '{}',
  log jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, id)
);
-- One run at a time per event: a second `start` while one is not cleaned up loses here.
CREATE UNIQUE INDEX tournament_test_runs_one ON tournament_test_runs (tenant_id) WHERE state <> 'cleaned';
ALTER TABLE tournament_test_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE tournament_test_runs FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON tournament_test_runs USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));
GRANT SELECT, INSERT, UPDATE, DELETE ON tournament_test_runs TO lanstage_tournament_app;
