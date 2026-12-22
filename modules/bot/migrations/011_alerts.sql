-- Additive (#1303): alerts in Discord (contracts/bot.md, Alerts in Discord).
--
-- One living message per incident: what the `admin.alert.*` events said so far (`view`), its
-- message, and the events still to show, each claimed from admin before it is shown. An event's
-- incidents are its own (RLS); the platform's belong to no event, and so does the platform's one
-- binding: the guild where platform alerts and `/platform status` live (O6). Both global tables
-- are on scripts/tenancy-global-tables.txt.

CREATE TABLE IF NOT EXISTS bot_alert_posts (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  incident_id text NOT NULL,
  view jsonb NOT NULL,
  channel_id text,
  message_id text,
  pending jsonb NOT NULL DEFAULT '[]',
  seen jsonb NOT NULL DEFAULT '[]',
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, incident_id)
);
ALTER TABLE bot_alert_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE bot_alert_posts FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON bot_alert_posts
  USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''))
  WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

CREATE TABLE IF NOT EXISTS bot_platform_alert_posts (
  incident_id text PRIMARY KEY,
  view jsonb NOT NULL,
  channel_id text,
  message_id text,
  pending jsonb NOT NULL DEFAULT '[]',
  seen jsonb NOT NULL DEFAULT '[]',
  updated_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS bot_platform_binding (
  only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row),
  guild_id text NOT NULL,
  alerts_channel_id text NOT NULL,
  alert_role_id text,
  bound_by text NOT NULL,
  bound_at timestamptz NOT NULL
);

GRANT SELECT, INSERT, UPDATE, DELETE ON bot_alert_posts, bot_platform_alert_posts,
  bot_platform_binding TO lanstage_bot_app;
