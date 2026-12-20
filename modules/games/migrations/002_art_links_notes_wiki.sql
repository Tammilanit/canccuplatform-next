-- Art, store links, notes and the wiki link (contracts/games.md, Art, Links and notes, The wiki
-- link; #1264). Additive only: new columns with defaults and a new table.

ALTER TABLE games_entries
  -- The organiser's own store links ([{store, url}]); null: the links from Discord's list.
  ADD COLUMN store_links jsonb,
  -- The crew's Markdown note: returned only to signed-in members, through its own read.
  ADD COLUMN note text NOT NULL DEFAULT '',
  ADD COLUMN note_updated_at timestamptz,
  -- The crew's wiki choice: their own address, or "no wiki page"; neither: the pattern's link.
  ADD COLUMN wiki_url text,
  ADD COLUMN wiki_none boolean NOT NULL DEFAULT false,
  -- The check's last clear answer for `wiki_checked_url` (false: a 404 or 410); a status that is
  -- not clear leaves it as it was.
  ADD COLUMN wiki_found boolean,
  ADD COLUMN wiki_checked_url text,
  -- The art sweep still has to look for this game's art, from `art_after` on.
  ADD COLUMN art_wanted boolean NOT NULL DEFAULT true,
  ADD COLUMN art_tries integer NOT NULL DEFAULT 0,
  ADD COLUMN art_after timestamptz;

-- The event's wiki (one row per event, games_event): the main page, the example page and its
-- game, the pattern with {Game_Name} (derived or typed), and when the check last ran.
ALTER TABLE games_event
  ADD COLUMN wiki_main text,
  ADD COLUMN wiki_example text,
  ADD COLUMN wiki_example_game text,
  ADD COLUMN wiki_pattern text,
  ADD COLUMN wiki_pattern_typed boolean NOT NULL DEFAULT false,
  -- Whether the wiki's hostname resolved to the event's LAN, at the last save or check.
  ADD COLUMN wiki_lan boolean NOT NULL DEFAULT false,
  ADD COLUMN wiki_revision integer NOT NULL DEFAULT 0,
  ADD COLUMN wiki_checked_at timestamptz,
  ADD COLUMN wiki_checked_revision integer;

-- Each art copy on the event's files (`<tenant>/games/art/<file>`). A copy spans the database and
-- the files, so it is written in steps (AGENTS.md, a write that spans two places): `writing` is
-- committed with its bytes reserved before the file is written, `ready` once it is; `dropping` is
-- a copy that was replaced. The sweep removes `dropping` copies and `writing` ones left behind by a
-- failure, and gives their bytes back.
CREATE TABLE games_art (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  file text NOT NULL,
  game_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('icon', 'cover')),
  -- Uploaded by the organiser: the sweep never replaces it.
  own boolean NOT NULL DEFAULT false,
  width integer NOT NULL,
  height integer NOT NULL,
  bytes integer NOT NULL,
  state text NOT NULL CHECK (state IN ('writing', 'ready', 'dropping')),
  created_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, file)
);
CREATE UNIQUE INDEX games_art_ready ON games_art (tenant_id, game_id, kind) WHERE state = 'ready';

ALTER TABLE games_art ENABLE ROW LEVEL SECURITY;
ALTER TABLE games_art FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON games_art USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));
GRANT SELECT, INSERT, UPDATE, DELETE ON games_art TO lanstage_games_app;
