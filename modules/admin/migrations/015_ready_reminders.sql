-- Additive (#1602; contracts/admin.md, The control center and the crew desk): the reminders before
-- the doors open, one row per event, doors' time and reminder (`week`, `day`, `hours`), kept
-- before it is sent, so a restart or a second container never sends one twice and a send the bus
-- refused goes again with the same event. An event's rows are its own, under RLS, and go with it.

CREATE TABLE IF NOT EXISTS admin_ready_reminders (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  doors_at timestamptz NOT NULL,
  reminder text NOT NULL CHECK (reminder IN ('week', 'day', 'hours')),
  due_at timestamptz NOT NULL,
  event jsonb NOT NULL,
  sent_at timestamptz,
  PRIMARY KEY (tenant_id, doors_at, reminder)
);
ALTER TABLE admin_ready_reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_ready_reminders FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON admin_ready_reminders
  USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''))
  WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

GRANT SELECT, INSERT, UPDATE, DELETE ON admin_ready_reminders TO lanstage_admin_app;
