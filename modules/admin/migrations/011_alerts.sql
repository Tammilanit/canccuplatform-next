-- Additive (#1302): alerts and incidents (contracts/admin.md, Alerts and incidents).
--
-- An event's incidents, the facts the engine reads (a screen dark since, the bot's client, the
-- storage) and the mutes its crew set are the event's: per tenant under RLS (D7). The platform's
-- incidents and mutes, and the "Alerts on until …" day, belong to no event: global tables on
-- scripts/tenancy-global-tables.txt. admin_alert_tenants names the events with facts or
-- incidents, a plain tenant reference, so the one engine finds them without a tenant set.
--
-- An incident's columns are what the engine and the pages select on; the rest of it (ack, mute,
-- told, reminders, parts, its timeline) is `body`, written whole by the engine.

CREATE TABLE IF NOT EXISTS admin_incidents (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  id text NOT NULL,
  subject text NOT NULL,
  kind text NOT NULL,
  opened_at timestamptz NOT NULL,
  closed_at timestamptz,
  body jsonb NOT NULL,
  PRIMARY KEY (tenant_id, id)
);
-- One incident per subject (the engine holds the lease; this holds when two ever overlap).
CREATE UNIQUE INDEX IF NOT EXISTS admin_incidents_one_open
  ON admin_incidents (tenant_id, subject) WHERE closed_at IS NULL;
CREATE INDEX IF NOT EXISTS admin_incidents_recent ON admin_incidents (tenant_id, opened_at DESC);
ALTER TABLE admin_incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_incidents FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON admin_incidents
  USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''))
  WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

CREATE TABLE IF NOT EXISTS admin_alert_facts (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  subject text NOT NULL,
  body jsonb NOT NULL,
  PRIMARY KEY (tenant_id, subject)
);
ALTER TABLE admin_alert_facts ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_alert_facts FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON admin_alert_facts
  USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''))
  WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

CREATE TABLE IF NOT EXISTS admin_alert_mutes (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  subject text NOT NULL,
  until timestamptz NOT NULL,
  actor_user_id text NOT NULL,
  note text,
  PRIMARY KEY (tenant_id, subject)
);
ALTER TABLE admin_alert_mutes ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_alert_mutes FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON admin_alert_mutes
  USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''))
  WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

CREATE TABLE IF NOT EXISTS admin_alert_tenants (
  tenant_id text PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS admin_platform_incidents (
  id text PRIMARY KEY,
  subject text NOT NULL,
  kind text NOT NULL,
  opened_at timestamptz NOT NULL,
  closed_at timestamptz,
  body jsonb NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS admin_platform_incidents_one_open
  ON admin_platform_incidents (subject) WHERE closed_at IS NULL;
CREATE INDEX IF NOT EXISTS admin_platform_incidents_recent
  ON admin_platform_incidents (opened_at DESC);

CREATE TABLE IF NOT EXISTS admin_platform_mutes (
  subject text PRIMARY KEY,
  until timestamptz NOT NULL,
  actor_user_id text NOT NULL,
  note text
);

-- One row at most: the superadmin's "Alerts on until …" day, ending by itself after it.
CREATE TABLE IF NOT EXISTS admin_platform_alerts (
  only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row),
  alerts_until date NOT NULL,
  actor_user_id text NOT NULL,
  set_at timestamptz NOT NULL
);

GRANT SELECT, INSERT, UPDATE, DELETE ON admin_incidents, admin_alert_facts, admin_alert_mutes,
  admin_alert_tenants, admin_platform_incidents, admin_platform_mutes, admin_platform_alerts
  TO lanstage_admin_app;
