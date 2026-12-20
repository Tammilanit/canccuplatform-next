-- Surges (contracts/games.md, Surges): the bot's minute counts per game, kept 48 hours for the
-- rising rule and the 24-hour preview (O2), and the surges themselves for the cool-down and the
-- end. Counts only, never who.
CREATE TABLE games_minutes (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  counted_at timestamptz NOT NULL,
  -- {"<game id>": players}: active games only, as the minute matched them.
  counts jsonb NOT NULL,
  PRIMARY KEY (tenant_id, counted_at)
);
CREATE TABLE games_surges (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  game_id text NOT NULL,
  started_at timestamptz NOT NULL,
  ended_at timestamptz,
  players integer NOT NULL,
  -- Counted minutes in a row below the threshold while it is on; two end it.
  below integer NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, game_id, started_at)
);
ALTER TABLE games_minutes ENABLE ROW LEVEL SECURITY;
ALTER TABLE games_minutes FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON games_minutes USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));
ALTER TABLE games_surges ENABLE ROW LEVEL SECURITY;
ALTER TABLE games_surges FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON games_surges USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));
GRANT SELECT, INSERT, UPDATE, DELETE ON games_minutes, games_surges TO lanstage_games_app;
