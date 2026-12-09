-- A story's history rows name the run they belong to (#1034): a story's rows otherwise name only
-- the story, so the dev-only test-run cleanup could not tell a Test Cup's champion replay from the
-- Demo Game Cup's. Old rows keep NULL.
ALTER TABLE moments_history ADD COLUMN story_run_id text;
