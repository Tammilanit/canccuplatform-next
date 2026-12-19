-- The tournament module's tables (contracts/tournament.md). Requests run as lanstage_tournament_app
-- (SET LOCAL ROLE), which RLS binds on every tenant table. Runs once: kit-ts runMigrations records it.

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'lanstage_tournament_app') THEN
    CREATE ROLE lanstage_tournament_app NOLOGIN NOSUPERUSER NOBYPASSRLS;
  END IF;
END
$$;

-- An event's tournaments; one is the default (P8).
CREATE TABLE tournament_tournaments (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  id text NOT NULL,
  name text NOT NULL,
  is_default boolean NOT NULL,
  settings jsonb NOT NULL,
  -- D3's last link: the order a tie-break game decided, user ids.
  tie_break jsonb NOT NULL DEFAULT '[]',
  leaderboard_version integer NOT NULL DEFAULT 0,
  revision integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, id)
);
CREATE UNIQUE INDEX tournament_tournaments_default ON tournament_tournaments (tenant_id) WHERE is_default;

-- One row per session. Every write to a session locks this row first (FOR UPDATE) and bumps
-- `revision`; the scheduler takes due rows with FOR UPDATE SKIP LOCKED (O1).
CREATE TABLE tournament_sessions (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  id text NOT NULL,
  tournament_id text NOT NULL,
  game_id text,
  game_name text NOT NULL,
  label text NOT NULL DEFAULT '',
  -- The most players, or null: no limit (U5).
  places integer,
  starts_at timestamptz NOT NULL,
  registration_opens_at timestamptz,
  registration_closes_at timestamptz NOT NULL,
  registration_reopened_until timestamptz,
  ends_at timestamptz,
  status text NOT NULL CHECK (status IN ('scheduled', 'registration_open', 'registration_closed',
    'running', 'finished', 'cancelled')),
  is_final boolean NOT NULL DEFAULT false,
  mode text NOT NULL CHECK (mode IN ('one_match', 'team_best_of_n', 'solo_rounds')),
  settings jsonb NOT NULL,
  show_preset text,
  place text,
  lobby_id text,
  run_id text NOT NULL,
  -- The run as its latest matches.* event carried it, applied by revision (E12).
  run jsonb,
  run_revision integer NOT NULL DEFAULT 0,
  -- The rooms the run asked the bot for, room key to name (gap 5).
  rooms jsonb NOT NULL DEFAULT '{}',
  -- Once per opening: a reopening clears it.
  last_call_at timestamptz,
  lobby_opened_at timestamptz,
  cancel_reason text,
  -- The catalogue's Results once finished, rebuilt by a recalculation.
  results jsonb,
  revision integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, tournament_id) REFERENCES tournament_tournaments (tenant_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX tournament_sessions_run ON tournament_sessions (tenant_id, run_id);
CREATE INDEX tournament_sessions_starts ON tournament_sessions (tenant_id, starts_at);

-- Solo sign-ups (U2): one per person and session.
CREATE TABLE tournament_registrations (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  session_id text NOT NULL,
  user_id text NOT NULL,
  discord_user_id text,
  name text NOT NULL,
  -- `cant_make_it`: gave up after the close; the crew decides (U7).
  state text NOT NULL CHECK (state IN ('registered', 'cant_make_it')),
  added_by text NOT NULL CHECK (added_by IN ('self', 'crew', 'finalist')),
  registered_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, session_id, user_id),
  FOREIGN KEY (tenant_id, session_id) REFERENCES tournament_sessions (tenant_id, id) ON DELETE CASCADE
);
-- "Remind me" (U20): reminded at the last call while not signed up.
CREATE TABLE tournament_interests (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  session_id text NOT NULL,
  user_id text NOT NULL,
  discord_user_id text,
  name text NOT NULL,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, session_id, user_id),
  FOREIGN KEY (tenant_id, session_id) REFERENCES tournament_sessions (tenant_id, id) ON DELETE CASCADE
);
-- "Ask to join" after the close (U20).
CREATE TABLE tournament_join_requests (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  id text NOT NULL,
  session_id text NOT NULL,
  user_id text NOT NULL,
  discord_user_id text,
  name text NOT NULL,
  state text NOT NULL CHECK (state IN ('pending', 'accepted', 'declined')),
  created_at timestamptz NOT NULL,
  decided_by_user_id text,
  decided_at timestamptz,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, session_id, user_id),
  FOREIGN KEY (tenant_id, session_id) REFERENCES tournament_sessions (tenant_id, id) ON DELETE CASCADE
);
-- A session's matches as the tournament's events name them, with the times each was reached.
CREATE TABLE tournament_matches (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  session_id text NOT NULL,
  id text NOT NULL,
  label text NOT NULL,
  round integer NOT NULL DEFAULT 1,
  called_at timestamptz,
  started_at timestamptz,
  finished_at timestamptz,
  -- The match's Results when it finished (events.md, Result).
  results jsonb,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, session_id) REFERENCES tournament_sessions (tenant_id, id) ON DELETE CASCADE
);
-- Season points per person and finished session: the run's placement through the tournament's table.
CREATE TABLE tournament_points (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  session_id text NOT NULL,
  position integer NOT NULL,
  -- Null once the person deleted their data: the row keeps the points and counts (D16).
  user_id text,
  discord_user_id text,
  name text NOT NULL,
  rank integer,
  team_id text,
  side_name text NOT NULL,
  points_placing integer NOT NULL,
  awards jsonb NOT NULL DEFAULT '[]',
  points integer NOT NULL,
  PRIMARY KEY (tenant_id, session_id, position),
  FOREIGN KEY (tenant_id, session_id) REFERENCES tournament_sessions (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX tournament_points_user ON tournament_points (tenant_id, user_id);

-- The grand final's players as the lead confirmed them (E5).
CREATE TABLE tournament_finalists (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  tournament_id text NOT NULL,
  position integer NOT NULL,
  user_id text,
  discord_user_id text,
  name text NOT NULL,
  confirmed_by_user_id text,
  confirmed_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, tournament_id, position),
  FOREIGN KEY (tenant_id, tournament_id) REFERENCES tournament_tournaments (tenant_id, id) ON DELETE CASCADE
);
-- The champions page's photos (D9): four slots per tournament, on the files volume.
CREATE TABLE tournament_photos (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  id text NOT NULL,
  tournament_id text NOT NULL,
  slot text NOT NULL CHECK (slot IN ('winner', 'second', 'third', 'moment')),
  file text NOT NULL,
  type text NOT NULL,
  bytes integer NOT NULL,
  uploaded_by_user_id text,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, tournament_id, slot),
  FOREIGN KEY (tenant_id, tournament_id) REFERENCES tournament_tournaments (tenant_id, id) ON DELETE CASCADE
);
-- The lead's, the crew's and the scheduler's changes (D7).
CREATE TABLE tournament_history (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  id bigint GENERATED ALWAYS AS IDENTITY,
  tournament_id text NOT NULL,
  session_id text,
  action text NOT NULL,
  reason text,
  actor_user_id text,
  actor_name text NOT NULL,
  at timestamptz NOT NULL,
  data jsonb NOT NULL DEFAULT '{}',
  PRIMARY KEY (tenant_id, id)
);
CREATE INDEX tournament_history_tournament ON tournament_history (tenant_id, tournament_id, at);

-- The matches events already applied: delivery is at least once (E12). Pruned after two days.
CREATE TABLE tournament_seen (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  event_id text NOT NULL,
  at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, event_id)
);
-- Idempotent writes (E2): a key's answer for 24 hours, per caller.
CREATE TABLE tournament_idempotency (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  caller text NOT NULL,
  key text NOT NULL,
  at timestamptz NOT NULL,
  status integer,
  body jsonb,
  PRIMARY KEY (tenant_id, caller, key)
);
-- The kit's outbox (E12): events stored in the write's transaction, sent after it commits.
CREATE TABLE tournament_outbox (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  seq bigint GENERATED ALWAYS AS IDENTITY,
  event text NOT NULL,
  PRIMARY KEY (tenant_id, seq)
);
ALTER TABLE tournament_tournaments ENABLE ROW LEVEL SECURITY;
ALTER TABLE tournament_tournaments FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON tournament_tournaments USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE tournament_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE tournament_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON tournament_sessions USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE tournament_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE tournament_registrations FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON tournament_registrations USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE tournament_interests ENABLE ROW LEVEL SECURITY;
ALTER TABLE tournament_interests FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON tournament_interests USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE tournament_join_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE tournament_join_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON tournament_join_requests USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE tournament_matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE tournament_matches FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON tournament_matches USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE tournament_points ENABLE ROW LEVEL SECURITY;
ALTER TABLE tournament_points FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON tournament_points USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE tournament_finalists ENABLE ROW LEVEL SECURITY;
ALTER TABLE tournament_finalists FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON tournament_finalists USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE tournament_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE tournament_photos FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON tournament_photos USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE tournament_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE tournament_history FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON tournament_history USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE tournament_seen ENABLE ROW LEVEL SECURITY;
ALTER TABLE tournament_seen FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON tournament_seen USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE tournament_idempotency ENABLE ROW LEVEL SECURITY;
ALTER TABLE tournament_idempotency FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON tournament_idempotency USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE tournament_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE tournament_outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON tournament_outbox USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

GRANT SELECT, INSERT, UPDATE, DELETE ON tournament_tournaments, tournament_sessions, tournament_registrations, tournament_interests, tournament_join_requests, tournament_matches, tournament_points, tournament_finalists, tournament_photos, tournament_history, tournament_seen, tournament_idempotency, tournament_outbox TO lanstage_tournament_app;

-- Global: the events with pending outbox rows, so the sender finds them without a tenant set.
CREATE TABLE tournament_outbox_tenants (
  tenant_id text PRIMARY KEY
);
-- Global: every event the tournament served, so the scheduler and the upkeep find each one.
CREATE TABLE tournament_tenants (
  tenant_id text PRIMARY KEY
);
GRANT SELECT, INSERT, UPDATE, DELETE ON tournament_outbox_tenants, tournament_tenants TO lanstage_tournament_app;
