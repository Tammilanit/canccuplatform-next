-- What the organiser's Games page's screenshots (scripts/demo-screenshots-games-crew.mjs, #1266)
-- need and the CI stack has no API for: the play time the plan's page draws (plan-organiser-games,
-- the pack's 06). Run by scripts/demo-screenshots as the database superuser, right before that
-- pass, on the CI stack only, after the hub's Games pass: its rows replace that pass's hours and
-- minutes where they meet, so the page draws the hours below. Superuser writes bypass RLS, so
-- `tenant_id` is given. The games are the demo's stand-in list (events/demo/games-list.json).
BEGIN;

-- Hours here: the bot's folded hours (bot_activity_hour, which its games read sums), spread over
-- the 20 hours before the last two, so Most played here ranks the played games: Racing League
-- 41 h, Space Pilots 33 h, Block Builders 27 h, Tactical Arena 19 h, Kart Party 6 h; Pixel Painter,
-- ignored, has 10 h that count nowhere until it is un-ignored.
INSERT INTO bot_activity_hour (tenant_id, hour, name, application_id, player_minutes, peak_players)
  SELECT 'demo', date_trunc('hour', now()) - k * interval '1 hour', g.name, g.app,
         g.hours * 3, g.peak
  FROM generate_series(2, 21) AS k,
    (VALUES ('Racing League', '100000000000000001', 41, 10),
            ('Space Pilots', '100000000000000002', 33, 7),
            ('Block Builders', '100000000000000003', 27, 5),
            ('Tactical Arena', '100000000000000004', 19, 4),
            ('Kart Party', '100000000000000005', 6, 6),
            ('Pixel Painter', '100000000000000006', 10, 2)) AS g (name, app, hours, peak)
  ON CONFLICT (tenant_id, hour, name) DO UPDATE
    SET application_id = EXCLUDED.application_id, player_minutes = EXCLUDED.player_minutes,
        peak_players = EXCLUDED.peak_players;

-- Players now and the day's surges: games' minute counts (games_minutes) for the last 24 hours.
-- The main games play steadily (9, 6, 4 and 3 players, which never rise, so never get hot); Kart
-- Party comes to 6 players in three bursts, three surges at the default settings (4 players, +2 in
-- 10 min, 15 min). The counts run 10 minutes past now: the page's "playing now" reads the latest
-- minute of the last 3, and a minute the stack's own bot counts meanwhile is older, so it is
-- only kept (contracts/games.md, Surges) and never hides the seed's; a minute the hub's pass
-- counted takes the seed's counts.
INSERT INTO games_minutes (tenant_id, counted_at, counts)
  SELECT 'demo', m,
    jsonb_build_object('g_100000000000000001', 9, 'g_100000000000000002', 6,
                       'g_100000000000000003', 4, 'g_100000000000000004', 3)
    || CASE WHEN burst.at IS NULL THEN '{}'::jsonb
            ELSE jsonb_build_object('g_100000000000000005',
                   least(6, 2 + extract(epoch FROM m - burst.at)::int / 60)) END
  FROM generate_series(date_trunc('minute', now()) - interval '24 hours',
                       date_trunc('minute', now()) + interval '10 minutes',
                       interval '1 minute') AS m
  LEFT JOIN LATERAL (
    SELECT b.at FROM (VALUES (date_trunc('minute', now()) - interval '20 hours 50 minutes'),
                             (date_trunc('minute', now()) - interval '9 hours 20 minutes'),
                             (date_trunc('minute', now()) - interval '2 hours 45 minutes')) AS b (at)
    WHERE m >= b.at AND m < b.at + interval '20 minutes'
  ) AS burst ON true
  ON CONFLICT (tenant_id, counted_at) DO UPDATE SET counts = EXCLUDED.counts;

COMMIT;
