-- Scoring (#128; contracts/tournament.md, Scoring): score screens, the game master's sheet per
-- match, remembered in-game names, the result's versions, and the AI reader's key and read log.
-- Additive only.

-- A score screen: the image on the files volume (re-encoded without metadata), its reader's draft,
-- and whether it counts. matches keeps the same screenshot by `screenshot_id` (contracts/matches.md).
CREATE TABLE tournament_screens (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  id text NOT NULL,
  session_id text NOT NULL,
  match_id text NOT NULL,
  screenshot_id text,
  file text NOT NULL,
  bytes integer NOT NULL,
  content_type text NOT NULL,
  source text NOT NULL CHECK (source IN ('crew', 'player')),
  -- Null once the uploader deleted their data: the screen stays with the match's result.
  uploaded_by_user_id text,
  uploaded_by_name text NOT NULL,
  state text NOT NULL CHECK (state IN ('draft', 'saved', 'discarded')),
  read jsonb,
  read_at timestamptz,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, session_id) REFERENCES tournament_sessions (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX tournament_screens_match ON tournament_screens (tenant_id, match_id);

-- The game master's decisions on one match's sheet until Score ready, and the rows it published.
CREATE TABLE tournament_sheets (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  match_id text NOT NULL,
  session_id text NOT NULL,
  decisions jsonb NOT NULL,
  -- The sheet's rows as Score ready saw them (sources, stats, awards); null before it.
  published jsonb,
  updated_at timestamptz NOT NULL,
  updated_by_user_id text,
  PRIMARY KEY (tenant_id, match_id),
  FOREIGN KEY (tenant_id, session_id) REFERENCES tournament_sessions (tenant_id, id) ON DELETE CASCADE
);

-- In-game names, per person per game (the catalogue id, else the game's name in lower case).
CREATE TABLE tournament_game_names (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  user_id text NOT NULL,
  game_key text NOT NULL,
  name text NOT NULL,
  linked_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, user_id, game_key)
);
-- A name stands for one person in a game, so a screenshot never matches two.
CREATE UNIQUE INDEX tournament_game_names_name ON tournament_game_names (tenant_id, game_key, lower(name));

-- A session's Results as each version had them: Score ready is version 1, each correction the next (D7).
CREATE TABLE tournament_result_versions (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  session_id text NOT NULL,
  version integer NOT NULL,
  results jsonb NOT NULL,
  reason text,
  actor_user_id text,
  actor_name text NOT NULL,
  at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, session_id, version),
  FOREIGN KEY (tenant_id, session_id) REFERENCES tournament_sessions (tenant_id, id) ON DELETE CASCADE
);
ALTER TABLE tournament_sessions ADD COLUMN result_version integer NOT NULL DEFAULT 0;
-- A participant's game stats and the sources that put them in the result (gap 17).
ALTER TABLE tournament_points ADD COLUMN game_stats jsonb NOT NULL DEFAULT '{}';
ALTER TABLE tournament_points ADD COLUMN sources jsonb;
ALTER TABLE tournament_points ADD COLUMN no_show boolean NOT NULL DEFAULT false;

-- The AI reader of the event: on or off, its daily bound, and its provider key, sealed with the
-- platform's secrets key and bound to the event (as pizza's, contracts/pizza.md, The AI reader).
CREATE TABLE tournament_reader (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  enabled boolean NOT NULL DEFAULT false,
  daily_reads integer NOT NULL DEFAULT 100,
  provider text,
  sealed text,
  last4 text,
  set_at timestamptz,
  set_by_user_id text,
  set_by_name text,
  last_used_at timestamptz,
  rejected_at timestamptz,
  PRIMARY KEY (tenant_id)
);

-- Every read: how it ended and what it cost; `counted` reads count against the day.
CREATE TABLE tournament_reads (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  id text NOT NULL,
  at timestamptz NOT NULL,
  day date NOT NULL,
  screen_id text,
  outcome text NOT NULL,
  reason text,
  input_tokens integer,
  output_tokens integer,
  cost_micro_usd integer,
  ms integer,
  counted boolean NOT NULL DEFAULT true,
  PRIMARY KEY (tenant_id, id)
);
CREATE INDEX tournament_reads_day ON tournament_reads (tenant_id, day);

ALTER TABLE tournament_screens ENABLE ROW LEVEL SECURITY;
ALTER TABLE tournament_screens FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON tournament_screens USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE tournament_sheets ENABLE ROW LEVEL SECURITY;
ALTER TABLE tournament_sheets FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON tournament_sheets USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE tournament_game_names ENABLE ROW LEVEL SECURITY;
ALTER TABLE tournament_game_names FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON tournament_game_names USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE tournament_result_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE tournament_result_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON tournament_result_versions USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE tournament_reader ENABLE ROW LEVEL SECURITY;
ALTER TABLE tournament_reader FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON tournament_reader USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE tournament_reads ENABLE ROW LEVEL SECURITY;
ALTER TABLE tournament_reads FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON tournament_reads USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

GRANT SELECT, INSERT, UPDATE, DELETE ON tournament_screens, tournament_sheets, tournament_game_names, tournament_result_versions, tournament_reader, tournament_reads TO lanstage_tournament_app;
