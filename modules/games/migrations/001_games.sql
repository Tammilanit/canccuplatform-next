-- The games module's tables (contracts/games.md). Requests run as lanstage_games_app (SET LOCAL
-- ROLE), which RLS binds on every tenant table. Runs once: kit-ts runMigrations records it.

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'lanstage_games_app') THEN
    CREATE ROLE lanstage_games_app NOLOGIN NOSUPERUSER NOBYPASSRLS;
  END IF;
END
$$;

-- Global: Discord's list of detectable applications, one row per entry (contracts/games.md,
-- Tenancy). The daily refresh replaces it in one transaction, so a failed refresh leaves the last
-- good list. `keys` holds the name and aliases trimmed, spaces folded and lower-cased: the
-- matching rule compares exactly that.
CREATE TABLE games_list (
  id text PRIMARY KEY,
  name text NOT NULL,
  aliases text[] NOT NULL DEFAULT '{}',
  keys text[] NOT NULL,
  steam_sku text,
  icon_hash text,
  cover_image_hash text,
  third_party_skus jsonb NOT NULL DEFAULT '[]'
);
CREATE INDEX games_list_keys ON games_list USING gin (keys);

-- Global: one row, the list's version (+1 on each refresh that changed it) and the last attempt.
CREATE TABLE games_list_state (
  one boolean PRIMARY KEY DEFAULT true CHECK (one),
  version integer NOT NULL DEFAULT 0,
  refreshed_at timestamptz,
  entries integer NOT NULL DEFAULT 0,
  attempted_at timestamptz,
  last_error text
);
INSERT INTO games_list_state DEFAULT VALUES;

-- The event's entries: the listed games that entered its catalogue (first counted, made a Main
-- game or ignored). The id is fixed by the list's application id (`g_<id>`), the same at every
-- event and before anyone plays it. Discord's identifiers are copied in, so a merge can move them.
CREATE TABLE games_entries (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  id text NOT NULL,
  list_id text NOT NULL,
  -- Discord's name, renamed by the daily refresh; `own_name` is the organiser's, which wins (E6).
  name text NOT NULL,
  own_name text,
  application_ids text[] NOT NULL DEFAULT '{}',
  name_aliases text[] NOT NULL DEFAULT '{}',
  -- What a merge or a moderator added at this event (Discord's stay in the two above).
  added_application_ids text[] NOT NULL DEFAULT '{}',
  added_aliases text[] NOT NULL DEFAULT '{}',
  steam_sku text,
  store_ids jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'hidden', 'merged')),
  merged_into text,
  -- Main games: their order, no cap (U9 B); null for every other entry.
  featured_position integer,
  ignored_at timestamptz,
  revision integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, id)
);
CREATE UNIQUE INDEX games_entries_list ON games_entries (tenant_id, list_id);

-- One row per event: the catalogue's version and the clone's snapshot of the source's order.
CREATE TABLE games_event (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  catalogue_version integer NOT NULL DEFAULT 0,
  -- Game ids in the order the source event had at the clone (D6 A); the order's last key.
  snapshot text[] NOT NULL DEFAULT '{}',
  cloned_from text,
  PRIMARY KEY (tenant_id)
);

-- The kit's outbox: events stored in the write's transaction, sent after it commits.
CREATE TABLE games_outbox (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  seq bigint GENERATED ALWAYS AS IDENTITY,
  event text NOT NULL,
  PRIMARY KEY (tenant_id, seq)
);

ALTER TABLE games_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE games_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON games_entries USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE games_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE games_event FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON games_event USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE games_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE games_outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON games_outbox USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

GRANT SELECT, INSERT, UPDATE, DELETE ON games_entries, games_event TO lanstage_games_app;
GRANT SELECT, INSERT, DELETE ON games_outbox TO lanstage_games_app;

-- Global: the events with pending outbox rows, so the sender finds them without a tenant set.
CREATE TABLE games_outbox_tenants (tenant_id text PRIMARY KEY);
-- Global: every event games served, so the daily refresh renames each one's entries.
CREATE TABLE games_tenants (tenant_id text PRIMARY KEY);

GRANT SELECT, INSERT, UPDATE, DELETE ON games_list, games_list_state TO lanstage_games_app;
-- UPDATE only because row locks (FOR KEY SHARE, FOR UPDATE) need it.
GRANT SELECT, INSERT, UPDATE, DELETE ON games_outbox_tenants, games_tenants TO lanstage_games_app;
