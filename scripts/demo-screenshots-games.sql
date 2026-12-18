-- What the Games pages' screenshots (scripts/demo-screenshots-games.mjs, #1267) need and the CI
-- stack has no API for: hours played at the demo event, which the bot counts from its Discord
-- guild's presence (contracts/bot.md, Counts) and games reads as the order's player-time and each
-- game's "h here". Six folded hours before this one, per game: its player-minutes and its peak.
-- Run by scripts/demo-screenshots as the database superuser, before the Games pass, on the CI
-- stack only; after the main pass, so no screen shot sees these hours.
-- Superuser writes bypass RLS, so `tenant_id` is given, as demo-screenshots-front.sql does.
BEGIN;

INSERT INTO bot_activity_hour (tenant_id, hour, name, application_id, player_minutes, peak_players)
  SELECT 'demo', date_trunc('hour', now()) - h * interval '1 hour', g.name, g.application_id,
         g.hours * 10, g.peak
  FROM (VALUES
    ('Space Pilots', '100000000000000002', 41, 9),
    ('Racing League', '100000000000000001', 33, 7),
    ('Block Builders', '100000000000000003', 27, 4),
    ('Kart Party', '100000000000000005', 19, 3),
    ('Tactical Arena', '100000000000000004', 11, 3),
    ('Rhythm Rush', '100000000000000008', 6, 2)
  ) AS g(name, application_id, hours, peak),
  generate_series(2, 7) AS h
  ON CONFLICT DO NOTHING;

COMMIT;
