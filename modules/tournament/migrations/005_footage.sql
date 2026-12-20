-- Clips and photos from the people taking part (#951; D22, D30, D32): one crew queue for the hub's
-- uploads and links, the bot's #tournaments pickup and the #photos reactions. Every item is kept
-- for the event's export, a rejected one too; only the crew's delete removes a row and its file.
CREATE TABLE tournament_footage (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  id text NOT NULL,
  session_id text,
  kind text NOT NULL CHECK (kind IN ('photo', 'clip', 'link')),
  source text NOT NULL CHECK (source IN ('hub', 'discord', 'photos')),
  -- The Discord message an item came from: the same message twice is one item.
  source_ref text,
  state text NOT NULL CHECK (state IN ('pending', 'approved', 'rejected')),
  reason text,
  link text,
  copy text NOT NULL DEFAULT 'none' CHECK (copy IN ('none', 'saved', 'failed')),
  -- The file the screens play, and a clip's upload as sent when the codec step made a new one.
  file text,
  type text,
  bytes bigint NOT NULL DEFAULT 0,
  original_file text,
  original_bytes bigint NOT NULL DEFAULT 0,
  codec text NOT NULL DEFAULT 'ok' CHECK (codec IN ('ok', 'pending', 'working', 'warn')),
  codec_at timestamptz,
  sound boolean NOT NULL DEFAULT false,
  pinned boolean NOT NULL DEFAULT false,
  push_at timestamptz,
  user_id text,
  discord_user_id text,
  name text NOT NULL,
  tagged jsonb NOT NULL DEFAULT '[]',
  decided_by_user_id text,
  decided_at timestamptz,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, source, source_ref),
  FOREIGN KEY (tenant_id, session_id) REFERENCES tournament_sessions (tenant_id, id) ON DELETE SET NULL (session_id)
);
CREATE INDEX tournament_footage_state ON tournament_footage (tenant_id, state, created_at);
CREATE INDEX tournament_footage_codec ON tournament_footage (tenant_id, codec) WHERE codec IN ('pending', 'working');

-- The event's footage settings: the link hosts and the limits (D22: settings, the mockup's defaults).
CREATE TABLE tournament_footage_settings (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  hosts text[] NOT NULL,
  clip_mb integer NOT NULL,
  photo_mb integer NOT NULL,
  shows_per_hour integer NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id)
);

ALTER TABLE tournament_footage ENABLE ROW LEVEL SECURITY;
ALTER TABLE tournament_footage FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON tournament_footage USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

ALTER TABLE tournament_footage_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE tournament_footage_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON tournament_footage_settings USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

GRANT SELECT, INSERT, UPDATE, DELETE ON tournament_footage, tournament_footage_settings TO lanstage_tournament_app;
