-- The zone's own ticker pace and smoothness (contracts/screen.md, Ticker and Motion and burn-in
-- drift; #922). Additive: existing zones get the contract's defaults, null (the event's pace) and
-- `smooth` (calmer transitions than the screens had, which `quick` keeps).
-- IF NOT EXISTS so a revert (which leaves the columns) followed by a re-land cannot fail on them.
ALTER TABLE screen_zones ADD COLUMN IF NOT EXISTS ticker_speed text
  CONSTRAINT screen_zones_ticker_speed CHECK (ticker_speed IN ('slow', 'normal', 'fast'));
ALTER TABLE screen_zones ADD COLUMN IF NOT EXISTS smoothness text NOT NULL DEFAULT 'smooth'
  CONSTRAINT screen_zones_smoothness CHECK (smoothness IN ('quick', 'smooth', 'very_smooth'));
