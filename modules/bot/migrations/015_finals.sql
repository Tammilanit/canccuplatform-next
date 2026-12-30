-- Additive (#1721): the event's Finals connection, the reader's last state and the news it told
-- (contracts/finals.md). The key stays in bot_provider_secrets (provider `finals`).

-- The address the platform calls (an https origin) and the one people open, saved only after a
-- test passed with the key that is stored beside it.
CREATE TABLE IF NOT EXISTS bot_finals_connections (
  tenant_id text PRIMARY KEY DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  address text NOT NULL,
  public_address text,
  tested_at timestamptz NOT NULL,
  revision integer NOT NULL DEFAULT 1
);
ALTER TABLE bot_finals_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE bot_finals_connections FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON bot_finals_connections
  USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''))
  WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));
GRANT SELECT, INSERT, UPDATE, DELETE ON bot_finals_connections TO lanstage_bot_app;

-- What the reader last saw, public fields only (never a lobby code, a Discord id or a link):
-- `view` is the internal read's season part, `marks` a keyed digest per match of what counts as
-- activity (its result, its reports, its lobby code), so a change is seen after a restart
-- without keeping the code itself (JSON null after a new key: nothing to compare with).
-- `failing_since` is set while the app does not answer.
CREATE TABLE IF NOT EXISTS bot_finals_state (
  tenant_id text PRIMARY KEY DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  view jsonb,
  marks jsonb NOT NULL DEFAULT '{}'::jsonb,
  checked_at timestamptz,
  answered_at timestamptz,
  failing_since timestamptz,
  failure text,
  last_activity_at timestamptz
);
ALTER TABLE bot_finals_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE bot_finals_state FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON bot_finals_state
  USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''))
  WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));
GRANT SELECT, INSERT, UPDATE, DELETE ON bot_finals_state TO lanstage_bot_app;

-- Each piece of news told once: its key is written in the same transaction as the event's
-- outbox row, so a restart or a second container never tells it again.
CREATE TABLE IF NOT EXISTS bot_finals_told (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  news_key text NOT NULL,
  told_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, news_key)
);
ALTER TABLE bot_finals_told ENABLE ROW LEVEL SECURITY;
ALTER TABLE bot_finals_told FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON bot_finals_told
  USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''))
  WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));
GRANT SELECT, INSERT, UPDATE, DELETE ON bot_finals_told TO lanstage_bot_app;

-- The events with a connection, a plain tenant reference, so the reader finds them without a
-- tenant set; `due_at` is the next read. Global: on scripts/tenancy-global-tables.txt.
CREATE TABLE IF NOT EXISTS bot_finals_routes (
  tenant_id text PRIMARY KEY,
  due_at timestamptz NOT NULL
);
GRANT SELECT, INSERT, UPDATE, DELETE ON bot_finals_routes TO lanstage_bot_app;
