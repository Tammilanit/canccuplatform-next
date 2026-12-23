-- Additive (#1529; contracts/tenants.md, Deleting a tenant and Deleting a user): a deleted event's
-- settings, profile and their histories go (`forget_db.py`), and a deleted person leaves every row
-- that names who did something. Such a row stays: a history line keeps what happened and when,
-- a mute, the event's webhook, the platform's alerts day and a fix switch keep working, so who
-- may now be null. No data is changed or lost here; only the app role's grants and the NOT NULL
-- of these who columns change.

GRANT DELETE ON admin_tenant_settings, admin_tenant_profile, admin_tenant_settings_changes,
  admin_tenant_profile_history TO lanstage_admin_app;
-- The histories stay a record: the app may clear who, never change what happened or when.
GRANT UPDATE (actor_user_id, changes) ON admin_tenant_settings_changes TO lanstage_admin_app;
GRANT UPDATE (actor_user_id) ON admin_tenant_profile_history TO lanstage_admin_app;

ALTER TABLE admin_tenant_settings_changes ALTER COLUMN actor_user_id DROP NOT NULL;
ALTER TABLE admin_tenant_profile_history ALTER COLUMN actor_user_id DROP NOT NULL;
ALTER TABLE admin_alert_mutes ALTER COLUMN actor_user_id DROP NOT NULL;
ALTER TABLE admin_alert_webhooks ALTER COLUMN set_by DROP NOT NULL;
ALTER TABLE admin_platform_mutes ALTER COLUMN actor_user_id DROP NOT NULL;
ALTER TABLE admin_platform_alerts ALTER COLUMN actor_user_id DROP NOT NULL;
ALTER TABLE admin_platform_fix_switches ALTER COLUMN actor_user_id DROP NOT NULL;
