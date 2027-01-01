-- Additive (#1733): the personal message when a Finals match is ready (contracts/bot.md, Finals
-- match messages).

-- One row per person and match, the told key (the match, the person's Discord account): written
-- in the read's transaction, then sent by a retried step after it. `team_id` is the team the
-- person plays the match in, the app's public id; nothing else of the person is kept. A row is
-- pending while `done_at` is NULL; `outcome` says how it ended (`notify`, `dm`, `dropped`,
-- `refused`, `moved`, `old`). The rows of a season go once the reader reads another season, with
-- the connection, and while Finals is off (the event archived).
CREATE TABLE IF NOT EXISTS bot_finals_calls (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  match_id text NOT NULL,
  discord_user_id text NOT NULL,
  season_id text NOT NULL,
  team_id text NOT NULL,
  created_at timestamptz NOT NULL,
  due_at timestamptz NOT NULL,
  claimed_until timestamptz,
  done_at timestamptz,
  outcome text,
  PRIMARY KEY (tenant_id, match_id, discord_user_id)
);
ALTER TABLE bot_finals_calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE bot_finals_calls FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON bot_finals_calls
  USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''))
  WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));
GRANT SELECT, INSERT, UPDATE, DELETE ON bot_finals_calls TO lanstage_bot_app;

-- The players read's memory, beside the view and never in it: whether the app answers it
-- (`ok`, or `missing` for an app that needs an update), when it was last asked, and a digest of
-- the ready matches and their teams' names, so it is asked again only when they change.
ALTER TABLE bot_finals_state ADD COLUMN IF NOT EXISTS calls jsonb NOT NULL DEFAULT '{}'::jsonb;
