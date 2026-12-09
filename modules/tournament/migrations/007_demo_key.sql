-- The dev seed's mark on the demo cup's tournaments (#1053): the `events/demo` name each was made
-- for. Tournament names are not unique and the crew may use the cup's; the seed finds, resets and
-- moves only tournaments it marked. Null on every other tournament, and outside dev.
ALTER TABLE tournament_tournaments ADD COLUMN demo_key text;
CREATE UNIQUE INDEX tournament_tournaments_demo_key ON tournament_tournaments (tenant_id, demo_key) WHERE demo_key IS NOT NULL;
