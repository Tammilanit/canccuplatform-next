-- Two more kinds of milestone (contracts/screen.md, Milestones; #1497, U8 A): people in voice and
-- players in one game. Additive: the kind's CHECK is widened (dropped and added back under its own
-- name, in this one file) and a nullable column keeps a game mark's game name for its card ("20 of
-- us in Demo Racer"). Each number still fires once per event and kind, whichever game reached it.
ALTER TABLE screen_milestones DROP CONSTRAINT screen_milestones_kind_check;
ALTER TABLE screen_milestones ADD CONSTRAINT screen_milestones_kind_check
  CHECK (kind IN ('online', 'hours', 'in_voice', 'game'));
ALTER TABLE screen_milestones ADD COLUMN subject text;
