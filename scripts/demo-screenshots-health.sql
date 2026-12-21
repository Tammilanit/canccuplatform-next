-- What Health's screenshots (scripts/demo-screenshots-health.mjs, #1302) need and the CI stack has
-- no API for: the demo event's incidents as sheet 02 draws them (one Down not acked, one Stuck
-- acked, one muted subject, and what fixed itself today), the facts that keep the engine holding
-- them open, the people who acked and muted, and a superadmin's session on the superadmin hostname
-- for Stack health (the trouble pass, demo-screenshots-pages.mjs): the cookie
-- lanstage_session=demo-superadmin, stored as its hash, as admin stores every session.
-- Run by scripts/demo-screenshots as the database superuser, after the front pass, on the CI stack
-- only. Superuser writes bypass RLS, so `tenant_id` is given, as deploy/compose.ci.yml's seed does.
-- The screens' subjects name no paired device, so no screen event ever changes their facts.
BEGIN;

INSERT INTO admin_users (id, discord_id, name, handle, created_at, last_seen_at) VALUES
  ('u_demo_two', 'demo-two-crew', 'Player Two', 'player.two', now(), now()),
  ('u_demo_three', 'demo-three-crew', 'Player Three', 'player.three', now(), now()),
  ('u_demo_sa', 'demo-superadmin', 'Demo Superadmin', 'demo.superadmin', now(), now())
  ON CONFLICT (discord_id) DO NOTHING;
-- tenants' registry holds the superadmin flag and two-factor, read at every lookup (#1301).
INSERT INTO users (id, discord_id, name, mfa_enabled, superadmin, audit_ref)
  VALUES ('u_demo_sa', 'demo-superadmin', 'Demo Superadmin', true, true, 'aud_demo_sa')
  ON CONFLICT (discord_id) DO UPDATE SET superadmin = true, mfa_enabled = true;
INSERT INTO admin_sessions (id_hash, user_id, created_at, last_seen_at, expires_at, platform,
                            mfa_enabled)
  VALUES (encode(sha256('demo-superadmin'::bytea), 'hex'), 'u_demo_sa', now(), now(),
          now() + interval '2 hours', true, true)
  ON CONFLICT (id_hash) DO UPDATE SET last_seen_at = now(), expires_at = now() + interval '2 hours';

-- An incident's body is what admin's store writes (alert_store.incident_body): every field but
-- the columns, times as ISO strings.
CREATE TEMP TABLE seed_incidents (id text, subject text, kind text, state text, name text,
  opened interval, closed interval, told interval, acked interval, acked_by text, note text,
  muted interval);
INSERT INTO seed_incidents VALUES
  ('inc_demo_dark', 'screen:demo-main-2', 'screen_dark', 'down', 'Main hall screen 2',
   '3 min', NULL, '1 min', NULL, NULL, NULL, NULL),
  ('inc_demo_stuck', 'screen:demo-lobby-3', 'screen_stuck', 'slow', 'Lobby screen 3',
   '12 min', NULL, '10 min', '8 min', 'u_demo_two', 'Going to the PC', NULL),
  ('inc_demo_muted', 'screen:demo-lobby', 'screen_dark', 'down', 'Lobby screen',
   '40 min', NULL, '38 min', NULL, NULL, NULL, '-60 min'),
  ('inc_demo_fixed', 'screen:demo-main-1', 'screen_dark', 'down', 'Main hall screen 1',
   '100 min', '86 min', '98 min', '95 min', 'u_demo_two', NULL, NULL),
  ('inc_demo_back_1', 'screen:demo-stage', 'screen_stuck', 'slow', 'Stage screen',
   '20 min', '19 min', '19 min 30 s', NULL, NULL, NULL, NULL),
  ('inc_demo_back_2', 'bot', 'bot_offline', 'down', 'Discord bot',
   '45 min', '44 min 20 s', '44 min 50 s', NULL, NULL, NULL, NULL),
  ('inc_demo_back_3', 'screen:demo-bar', 'screen_dark', 'down', 'Bar screen',
   '70 min', '68 min', '68 min 30 s', NULL, NULL, NULL, NULL);

DELETE FROM admin_incidents WHERE tenant_id = 'demo' AND id LIKE 'inc_demo_%';
INSERT INTO admin_incidents (tenant_id, id, subject, kind, opened_at, closed_at, body)
  SELECT 'demo', id, subject, kind, now() - opened, now() - closed,
    jsonb_build_object(
      'state', state, 'name', name, 'audience', 'event',
      'acked_at', to_jsonb(now() - acked), 'acked_by', acked_by, 'ack_note', note,
      'keeps_changing', false,
      'told_at', to_jsonb(now() - told), 'last_told_at', to_jsonb(now() - told),
      'reminders', 0, 'muted_until', to_jsonb(now() - muted),
      'parts', '[]'::jsonb, 'zone', NULL, 'detail', '',
      'timeline', jsonb_strip_nulls(jsonb_build_array(
        jsonb_build_object('at', now() - opened, 'what', 'opened'),
        jsonb_build_object('at', now() - told, 'what', 'told'),
        CASE WHEN acked IS NOT NULL THEN jsonb_strip_nulls(jsonb_build_object('at', now() - acked,
          'what', 'acked', 'actor_user_id', acked_by, 'note', note)) END,
        CASE WHEN muted IS NOT NULL THEN jsonb_build_object('at', now() - interval '30 min',
          'what', 'muted', 'actor_user_id', 'u_demo_three', 'note', 'PC moved') END,
        CASE WHEN closed IS NOT NULL THEN jsonb_build_object('at', now() - closed,
          'what', 'recovered') END)))
  FROM seed_incidents;
UPDATE admin_incidents SET body = jsonb_set(body, '{timeline}',
    (SELECT jsonb_agg(e) FROM jsonb_array_elements(body -> 'timeline') e WHERE e <> 'null'))
  WHERE tenant_id = 'demo' AND id LIKE 'inc_demo_%';

-- What the engine reads for the open ones: still not ok, so it keeps them open.
INSERT INTO admin_alert_facts (tenant_id, subject, body)
  SELECT 'demo', subject, jsonb_build_object('subject', subject, 'ok', false,
    'since', now() - opened - interval '2 min', 'kind', kind, 'name', name, 'flips', '[]'::jsonb,
    'folded_into', NULL, 'parts', '[]'::jsonb, 'zone', NULL, 'detail', '')
  FROM seed_incidents WHERE closed IS NULL
  ON CONFLICT (tenant_id, subject) DO UPDATE SET body = EXCLUDED.body;
INSERT INTO admin_alert_mutes (tenant_id, subject, until, actor_user_id, note)
  VALUES ('demo', 'screen:demo-lobby', now() + interval '60 min', 'u_demo_three', 'PC moved')
  ON CONFLICT (tenant_id, subject) DO UPDATE SET until = EXCLUDED.until;
INSERT INTO admin_alert_tenants (tenant_id) VALUES ('demo') ON CONFLICT DO NOTHING;

COMMIT;
