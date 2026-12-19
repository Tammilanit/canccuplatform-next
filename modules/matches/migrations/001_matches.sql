-- The matches module's tables (contracts/matches.md). Requests run as lanstage_matches_app (SET
-- LOCAL ROLE), which RLS binds on every tenant table. Runs once: kit-ts runMigrations records it.

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'lanstage_matches_app') THEN
    CREATE ROLE lanstage_matches_app NOLOGIN NOSUPERUSER NOBYPASSRLS;
  END IF;
END
$$;

-- One row per run. Every write to a run or anything in it locks this row first (FOR UPDATE) and
-- bumps `revision`, so two crew members' presses are taken one after the other (E12).
CREATE TABLE matches_runs (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  id text NOT NULL,
  purpose text NOT NULL CHECK (purpose IN ('tournament_session')),
  owner_module text NOT NULL,
  owner_id text,
  game_id text,
  game_name text NOT NULL,
  -- "The same game" for strengths, seeding and last time's pairs: the catalogue id, else the name.
  game_key text NOT NULL,
  mode text NOT NULL CHECK (mode IN ('one_match', 'team_best_of_n', 'solo_rounds')),
  settings jsonb NOT NULL,
  state text NOT NULL CHECK (state IN ('setup', 'locked', 'done', 'cancelled')),
  -- The core's built format and the run's seed, frozen at Lock (D18).
  format jsonb,
  seed bigint,
  -- The sides in seed order: the crew's order before Lock, the drawn one from Lock on.
  seeding jsonb,
  runner_user_id text,
  runner_name text,
  runner_since timestamptz,
  delay_minutes integer NOT NULL DEFAULT 0,
  restarts integer NOT NULL DEFAULT 0,
  placements jsonb,
  cancel_reason text,
  revision integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL,
  locked_at timestamptz,
  settled_at timestamptz,
  cancelled_at timestamptz,
  PRIMARY KEY (tenant_id, id)
);
CREATE UNIQUE INDEX matches_runs_owner ON matches_runs (tenant_id, owner_module, owner_id)
  WHERE owner_id IS NOT NULL;
CREATE INDEX matches_runs_game ON matches_runs (tenant_id, game_key, created_at);

-- The people a run plays with, as the owner signed them up. Names are kept as they were then.
CREATE TABLE matches_entrants (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  run_id text NOT NULL,
  id text NOT NULL,
  user_id text,
  discord_user_id text,
  name text NOT NULL,
  position integer NOT NULL,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, run_id) REFERENCES matches_runs (tenant_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX matches_entrants_user ON matches_entrants (tenant_id, run_id, user_id)
  WHERE user_id IS NOT NULL;

CREATE TABLE matches_teams (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  run_id text NOT NULL,
  id text NOT NULL,
  number integer NOT NULL,
  name text NOT NULL,
  formed_by text NOT NULL CHECK (formed_by IN ('crew', 'random')),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, run_id) REFERENCES matches_runs (tenant_id, id) ON DELETE CASCADE
);

-- One team per entrant at most; who is in none is a leftover.
CREATE TABLE matches_team_members (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  run_id text NOT NULL,
  entrant_id text NOT NULL,
  team_id text NOT NULL,
  pinned boolean NOT NULL DEFAULT false,
  PRIMARY KEY (tenant_id, entrant_id),
  FOREIGN KEY (tenant_id, entrant_id) REFERENCES matches_entrants (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, team_id) REFERENCES matches_teams (tenant_id, id) ON DELETE CASCADE
);

-- Keep-apart pairs of one run, each pair once (a < b).
CREATE TABLE matches_keep_apart (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  run_id text NOT NULL,
  a text NOT NULL,
  b text NOT NULL,
  PRIMARY KEY (tenant_id, run_id, a, b),
  CHECK (a < b),
  FOREIGN KEY (tenant_id, a) REFERENCES matches_entrants (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, b) REFERENCES matches_entrants (tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE matches_rounds (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  run_id text NOT NULL,
  number integer NOT NULL,
  -- The seed of this round's draw (D18), so it can be replayed.
  seed bigint NOT NULL,
  opened_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, run_id, number),
  FOREIGN KEY (tenant_id, run_id) REFERENCES matches_runs (tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE matches_matches (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  run_id text NOT NULL,
  id text NOT NULL,
  round integer NOT NULL,
  grp integer NOT NULL,
  label text NOT NULL,
  -- The core's ids of the sides: team ids, or entrant ids in solo play.
  sides jsonb NOT NULL,
  state text NOT NULL CHECK (state IN ('waiting', 'playing', 'scoring', 'scored')),
  runner_user_id text,
  runner_name text,
  runner_since timestamptz,
  scored_at timestamptz,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, run_id, round, grp),
  FOREIGN KEY (tenant_id, run_id) REFERENCES matches_runs (tenant_id, id) ON DELETE CASCADE
);

-- Each game a match played: its finishing order, ids from 1st place down.
CREATE TABLE matches_games (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  match_id text NOT NULL,
  number integer NOT NULL,
  result jsonb NOT NULL,
  recorded_by_user_id text,
  recorded_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, match_id, number),
  FOREIGN KEY (tenant_id, match_id) REFERENCES matches_matches (tenant_id, id) ON DELETE CASCADE
);

-- The timeline: the run's steps (scope '') and each bracket match's (scope = the match id).
CREATE TABLE matches_steps (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  run_id text NOT NULL,
  scope text NOT NULL,
  step text NOT NULL,
  position integer NOT NULL,
  state text NOT NULL CHECK (state IN ('pending', 'done', 'not_needed')),
  taken_by_user_id text,
  taken_by_name text,
  taken_at timestamptz,
  PRIMARY KEY (tenant_id, run_id, scope, step),
  FOREIGN KEY (tenant_id, run_id) REFERENCES matches_runs (tenant_id, id) ON DELETE CASCADE
);

-- What the run asked of the bot, and its answer: the desk's "ask the bot again" (E3).
CREATE TABLE matches_requests (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  run_id text NOT NULL,
  id text NOT NULL,
  -- The order they were sent in, also within one write.
  seq bigint GENERATED ALWAYS AS IDENTITY,
  kind text NOT NULL CHECK (kind IN ('rooms', 'moves', 'roster', 'messages', 'release')),
  match_id text,
  payload jsonb NOT NULL,
  state text NOT NULL CHECK (state IN ('sent', 'answered')),
  sent_at timestamptz NOT NULL,
  answered_at timestamptz,
  answer jsonb,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, run_id) REFERENCES matches_runs (tenant_id, id) ON DELETE CASCADE
);

-- Voice rooms the bot made for a run: its lobby and one per team.
CREATE TABLE matches_rooms (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  run_id text NOT NULL,
  room_key text NOT NULL,
  channel_id text NOT NULL,
  name text NOT NULL,
  PRIMARY KEY (tenant_id, run_id, room_key),
  FOREIGN KEY (tenant_id, run_id) REFERENCES matches_runs (tenant_id, id) ON DELETE CASCADE
);

-- Roster snapshots (presence data): who was where at "take the roster" and at Lock.
CREATE TABLE matches_rosters (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  run_id text NOT NULL,
  id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('lobby', 'lock')),
  source text NOT NULL CHECK (source IN ('bot', 'manual')),
  captured_at timestamptz NOT NULL,
  rows jsonb NOT NULL,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, run_id) REFERENCES matches_runs (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX matches_rosters_run ON matches_rosters (tenant_id, run_id, captured_at);

-- Score screenshots: drafts until the runner saves them (D26 B).
CREATE TABLE matches_screenshots (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  run_id text NOT NULL,
  id text NOT NULL,
  match_id text NOT NULL,
  file text NOT NULL,
  source text NOT NULL CHECK (source IN ('crew', 'player')),
  draft jsonb NOT NULL DEFAULT '{}',
  state text NOT NULL CHECK (state IN ('draft', 'saved', 'discarded')),
  uploaded_by_user_id text,
  uploaded_by_name text,
  created_at timestamptz NOT NULL,
  decided_by_user_id text,
  decided_at timestamptz,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, match_id) REFERENCES matches_matches (tenant_id, id) ON DELETE CASCADE
);

-- Idempotent writes (E2): a key's answer for 24 hours, per caller.
CREATE TABLE matches_idempotency (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  caller text NOT NULL,
  key text NOT NULL,
  at timestamptz NOT NULL,
  status integer,
  body jsonb,
  PRIMARY KEY (tenant_id, caller, key)
);

-- The kit's outbox (E12): events stored in the write's transaction, sent after it commits.
CREATE TABLE matches_outbox (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  seq bigint GENERATED ALWAYS AS IDENTITY,
  event text NOT NULL,
  PRIMARY KEY (tenant_id, seq)
);

ALTER TABLE matches_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE matches_runs FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON matches_runs USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE matches_entrants ENABLE ROW LEVEL SECURITY;
ALTER TABLE matches_entrants FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON matches_entrants USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE matches_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE matches_teams FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON matches_teams USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE matches_team_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE matches_team_members FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON matches_team_members USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE matches_keep_apart ENABLE ROW LEVEL SECURITY;
ALTER TABLE matches_keep_apart FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON matches_keep_apart USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE matches_rounds ENABLE ROW LEVEL SECURITY;
ALTER TABLE matches_rounds FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON matches_rounds USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE matches_matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE matches_matches FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON matches_matches USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE matches_games ENABLE ROW LEVEL SECURITY;
ALTER TABLE matches_games FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON matches_games USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE matches_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE matches_steps FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON matches_steps USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE matches_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE matches_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON matches_requests USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE matches_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE matches_rooms FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON matches_rooms USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE matches_rosters ENABLE ROW LEVEL SECURITY;
ALTER TABLE matches_rosters FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON matches_rosters USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE matches_screenshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE matches_screenshots FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON matches_screenshots USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE matches_idempotency ENABLE ROW LEVEL SECURITY;
ALTER TABLE matches_idempotency FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON matches_idempotency USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE matches_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE matches_outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON matches_outbox USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

GRANT SELECT, INSERT, UPDATE, DELETE ON matches_runs, matches_entrants, matches_teams,
  matches_team_members, matches_keep_apart, matches_rounds, matches_matches, matches_games,
  matches_steps, matches_requests, matches_rooms, matches_rosters, matches_screenshots,
  matches_idempotency, matches_outbox TO lanstage_matches_app;

-- Global: the events with pending outbox rows, so the sender finds them without a tenant set.
CREATE TABLE matches_outbox_tenants (
  tenant_id text PRIMARY KEY
);
-- Global: every event matches served, so the hourly upkeep finds each one's old keys.
CREATE TABLE matches_tenants (
  tenant_id text PRIMARY KEY
);
GRANT SELECT, INSERT, UPDATE, DELETE ON matches_outbox_tenants, matches_tenants TO lanstage_matches_app;
