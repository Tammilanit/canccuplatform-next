-- What the front-door screenshots (scripts/demo-screenshots-front.mjs) need and the CI stack has
-- no API for: people who signed in (admin's sign-in needs Discord, which CI cannot run), a session
-- without a role, events before, after and away from their venue, the archived one's item, and
-- the demo event bound to a Discord server (psql's `bot_guild`).
-- Run by scripts/demo-screenshots as the database superuser, after the first pass, on the CI
-- stack only.
-- Superuser writes bypass RLS, so `tenant_id` is given, as deploy/compose.ci.yml's seed does.
BEGIN;

-- People (#437): 38 players, a long name, and Player Zero, who signed in a minute ago and has no
-- role yet. Last here spreads over the past day; a few are admins.
INSERT INTO admin_users (id, discord_id, name, handle, created_at, last_seen_at)
  SELECT 'u_demo_' || lpad(n::text, 2, '0'), 'demo-' || n, 'Player ' || n, 'player.' || n,
         now() - interval '2 days', now() - n * interval '37 minutes'
  FROM generate_series(1, 38) AS n
  ON CONFLICT (discord_id) DO NOTHING;
INSERT INTO admin_users (id, discord_id, name, handle, created_at, last_seen_at) VALUES
  ('u_demo_long', 'demo-long', 'Player With A Very Long Display Name of the Northern Crew',
   'player.with.a.very.long.display.name', now(), now() - interval '30 minutes'),
  ('u_demo_new', 'demo-new', 'Player Zero', 'player.zero', now(), now() - interval '1 minute')
  ON CONFLICT (discord_id) DO NOTHING;
INSERT INTO admin_roles (user_id, role, granted_at)
  SELECT id, 'admin', now() FROM admin_users
  WHERE id IN ('u_demo_01', 'u_demo_02', 'u_demo_03', 'u_demo_04', 'u_demo_05', 'u_demo_long')
  ON CONFLICT (user_id) DO NOTHING;
-- The cookie lanstage_session=demo-no-role (stored as its hash, as admin stores every session).
INSERT INTO admin_sessions (id_hash, user_id, created_at, last_seen_at, expires_at)
  VALUES (encode(sha256('demo-no-role'::bytea), 'hex'), 'u_demo_new', now(), now(),
          now() + interval '2 hours')
  ON CONFLICT (id_hash) DO UPDATE SET last_seen_at = now(), expires_at = now() + interval '2 hours';

-- Check-in (#441): the demo event's attendee network, whose password the done page shows.
UPDATE venue_info SET wifi = '[{"ssid": "demo-guest", "password": null, "note": null, "visibility": "public"}, {"ssid": "demo-attendees", "password": "demo-pass-2026", "note": null, "visibility": "attendees"}]'
  WHERE tenant_id = 'demo';

-- An archived event (sign-in's "Sign in to look back", check-in has closed), one that starts in
-- three days (check-in opens on …), and one whose venue is elsewhere (check in at the venue).
INSERT INTO venues (id, name, addresses, wifi)
  VALUES ('demo-elsewhere-venue', 'Demo Hall', '{192.0.2.0/24}',
          '[{"ssid": "demo-hall", "password": null, "note": null, "visibility": "public"}]')
  ON CONFLICT DO NOTHING;
INSERT INTO tenants (id, name, time_zone, venue_id, status, starts_at, ends_at) VALUES
  ('demo-archived', 'Demo Event', 'UTC', 'demo-venue', 'archived',
   now() - interval '30 days', now() - interval '29 days'),
  ('demo-soon', 'Demo Event', 'UTC', 'demo-venue', 'live',
   date_trunc('day', now()) + interval '3 days 17 hours', date_trunc('day', now()) + interval '4 days 22 hours'),
  ('demo-elsewhere', 'Demo Event', 'UTC', 'demo-elsewhere-venue', 'live', NULL, NULL)
  ON CONFLICT DO NOTHING;
-- The front door (#750): a draft, which a guest sees only as not open yet, and an event whose
-- pages open only at its venue, which CI is not at.
INSERT INTO tenants (id, name, time_zone, venue_id, status, starts_at, ends_at, info_page_mode)
  VALUES
  ('demo-draft', 'Demo Event', 'UTC', 'demo-venue', 'draft',
   date_trunc('day', now()) + interval '10 days 17 hours', date_trunc('day', now()) + interval '11 days 22 hours',
   'public'),
  ('demo-venue-only', 'Demo Event', 'UTC', 'demo-elsewhere-venue', 'live',
   date_trunc('day', now()) - interval '7 hours', date_trunc('day', now()) + interval '1 day 22 hours',
   'venue_only')
  ON CONFLICT DO NOTHING;
-- An event whose organiser chose "Only from the venue's network" (#778), at a venue CI is not at:
-- its organiser pages refuse in words.
INSERT INTO tenants (id, name, time_zone, venue_id, status, admin_access)
  VALUES ('demo-restricted', 'Demo Event', 'UTC', 'demo-elsewhere-venue', 'live', 'restricted')
  ON CONFLICT DO NOTHING;
INSERT INTO venue_info (tenant_id, venue_id, copied_at, revision, wifi)
  VALUES ('demo-elsewhere', 'demo-elsewhere-venue', now(), 1,
          '[{"ssid": "demo-hall", "password": null, "note": null, "visibility": "public"}]')
  ON CONFLICT DO NOTHING;
INSERT INTO hostnames (hostname, tenant_id, kind, status, is_primary) VALUES
  ('demo-archived.localhost', 'demo-archived', 'platform', 'active', true),
  ('demo-soon.localhost', 'demo-soon', 'platform', 'active', true),
  ('demo-elsewhere.localhost', 'demo-elsewhere', 'platform', 'active', true),
  ('demo-draft.localhost', 'demo-draft', 'platform', 'active', true),
  ('demo-venue-only.localhost', 'demo-venue-only', 'platform', 'active', true),
  ('demo-restricted.localhost', 'demo-restricted', 'platform', 'active', true)
  ON CONFLICT DO NOTHING;
-- The archived event's run of show (#439): one item of its day, which its pages show read-only.
-- Its state row too, so the agenda never adds its starter kinds beside this one (store.ensure_event).
INSERT INTO agenda_state (tenant_id) VALUES ('demo-archived') ON CONFLICT DO NOTHING;
INSERT INTO agenda_kinds (tenant_id, key, name, builtin) VALUES ('demo-archived', 'other', 'Other', true)
  ON CONFLICT DO NOTHING;
INSERT INTO agenda_items (tenant_id, id, title, kind, starts_at, ends_at, planned_starts_at,
                          planned_ends_at, visibility)
  VALUES ('demo-archived', 'demo-archived-show', 'Show', 'other',
          now() - interval '30 days' + interval '2 hours', now() - interval '30 days' + interval '3 hours',
          now() - interval '30 days' + interval '2 hours', now() - interval '30 days' + interval '3 hours',
          'public')
  ON CONFLICT DO NOTHING;
-- The Discord page's bound views (#765): the demo event bound to the guild scripts/demo-screenshots
-- made in the fake Discord, as a finished install binds it; the install's own checks need the
-- person's Discord id, which tenants serves once #150 lands. Bound a few minutes before the shots,
-- its commands written a minute later, so the page's times sit by the event's clock as an install
-- just made would (O6, O7 of the step 6 book: a day back read as wrong beside it). A run again
-- binds the new guild in place of the last, at the new times.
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
