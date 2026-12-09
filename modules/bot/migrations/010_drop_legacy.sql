-- DESTRUCTIVE (AGENTS.md, Migrations; needs the maintainer's accept, #1071): drops
-- bot_legacy, the legacy bot import's table (008). Nothing is migrated (ADR 0033, superseding
-- 0004): the import is gone, and nothing has read the table since. It was empty on every host
-- (the dev server: 0 rows, 2026-12-09); IF EXISTS keeps a stack that never ran 008 fine.
SET LOCAL lock_timeout = '5s';
DROP TABLE IF EXISTS bot_legacy;
