-- The demo event bound to the guild scripts/demo-screenshots made in the fake Discord (psql's
-- `bot_guild`), as a finished install binds it, and no purpose picked yet; the install's own checks
-- need the person's Discord id, which tenants serves once #150 lands. Run by scripts/demo-screenshots
-- as the database superuser on the CI stack only: after the front-door seed, for the Discord
-- page's bound views (#765), and again before Health's pass (#1303), since the front pass's last
-- Discord shot unbinds the event and the bot leaves that guild.
-- Bound a few minutes before the shots, its commands written a minute later, so the page's times
-- sit by the event's clock as an install just made would (O6, O7 of the step 6 book: a day back
-- read as wrong beside it). A run again binds the new guild in place of the last, at the new times.
BEGIN;
DELETE FROM bot_purposes WHERE tenant_id = 'demo';
DELETE FROM bot_guild_routes WHERE tenant_id = 'demo';
INSERT INTO bot_bindings (tenant_id, guild_id, guild_name, application_id, bound_by, bound_at,
                          commands_status, commands_registered_at)
  VALUES ('demo', :'bot_guild', 'Demo Community', '100000000000000002', 'demo-ci',
          now() - interval '3 minutes', 'registered', now() - interval '2 minutes')
  ON CONFLICT (tenant_id) DO UPDATE SET guild_id = EXCLUDED.guild_id,
    guild_name = EXCLUDED.guild_name, application_id = EXCLUDED.application_id,
    bound_by = EXCLUDED.bound_by, bound_at = EXCLUDED.bound_at,
    commands_status = EXCLUDED.commands_status,
    commands_registered_at = EXCLUDED.commands_registered_at,
    commands_flags_version = NULL, commands_error_code = NULL, commands_hash = NULL;
INSERT INTO bot_guild_routes (guild_id, tenant_id, application_id)
  VALUES (:'bot_guild', 'demo', '100000000000000002');
COMMIT;
