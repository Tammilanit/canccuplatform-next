-- Frame 07 C (#1304, scripts/demo-screenshots-health.mjs --gave-up): the demo event's bot offline,
-- three automatic reconnects refused for its token and the rule given up, which no API of the CI
-- stack makes. Run by scripts/demo-screenshots as the database superuser after the trouble pass,
-- so no other Health shot shows it; after demo-screenshots-health.sql, whose people it names.
-- Superuser writes bypass RLS, so `tenant_id` is given. An incident's body and timeline are what
-- admin's store writes (alert_store.incident_body), a track what fix_store.track_json writes.
BEGIN;

DELETE FROM admin_incidents WHERE tenant_id = 'demo' AND id = 'inc_demo_gave_up';
INSERT INTO admin_incidents (tenant_id, id, subject, kind, opened_at, closed_at, body)
  SELECT 'demo', 'inc_demo_gave_up', 'bot', 'bot_offline', now() - interval '24 min', NULL,
    jsonb_build_object(
      'state', 'down', 'name', 'Discord bot', 'audience', 'event',
      'acked_at', NULL, 'acked_by', NULL, 'ack_note', NULL, 'keeps_changing', false,
      'told_at', now() - interval '23 min', 'last_told_at', now() - interval '23 min',
      'reminders', 0, 'muted_until', NULL, 'parts', '[]'::jsonb, 'zone', NULL,
      'detail', 'token refused',
      'timeline', jsonb_build_array(
        jsonb_build_object('at', now() - interval '24 min', 'what', 'opened'),
        jsonb_build_object('at', now() - interval '23 min', 'what', 'told'),
        jsonb_build_object('at', now() - interval '22 min', 'what', 'fix_ran',
          'fix', 'Reconnect: token refused'),
        jsonb_build_object('at', now() - interval '17 min', 'what', 'fix_ran',
          'fix', 'Reconnect: token refused'),
        jsonb_build_object('at', now() - interval '12 min', 'what', 'fix_ran',
          'fix', 'Reconnect: token refused'),
        jsonb_build_object('at', now() - interval '12 min', 'what', 'fix_gave_up',
          'fix', 'after 3 tries')));

-- What keeps it open, and the rule's track given up, so the engine neither closes it nor tries
-- a fourth reconnect while the shot is taken.
INSERT INTO admin_alert_facts (tenant_id, subject, body)
  VALUES ('demo', 'bot', jsonb_build_object('subject', 'bot', 'ok', false,
    'since', now() - interval '26 min', 'kind', 'bot_offline', 'name', 'Discord bot',
    'flips', '[]'::jsonb, 'folded_into', NULL, 'parts', '[]'::jsonb, 'zone', NULL,
    'detail', 'token refused'))
  ON CONFLICT (tenant_id, subject) DO UPDATE SET body = EXCLUDED.body;
INSERT INTO admin_fix_tracks (tenant_id, rule, subject, body)
  VALUES ('demo', 'reconnect_bot', 'bot', jsonb_build_object('since', now() - interval '25 min',
    'gave_up_at', now() - interval '12 min', 'blocked_at', NULL, 'waiting', false, 'idle', false,
    'name', 'Discord bot'))
  ON CONFLICT (tenant_id, rule, subject) DO UPDATE SET body = EXCLUDED.body;

COMMIT;
