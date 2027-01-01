-- Additive (#1729): what a corrected result needs of the told news, the crew's messages' state,
-- and the Finals posts waiting to go to Discord (contracts/finals.md, A corrected result;
-- contracts/bot.md, Finals posts).

-- A told result, with its round, so the reader sees it undone or decided otherwise and knows
-- which later rounds followed from it. NULL on the rows told before: never taken as undone.
ALTER TABLE bot_finals_told ADD COLUMN IF NOT EXISTS round integer;
ALTER TABLE bot_finals_told ADD COLUMN IF NOT EXISTS result jsonb;

-- The crew's messages' memory, beside the view and never in it: the matches with two different
-- reports, and when sign-up was last full (its season and time).
ALTER TABLE bot_finals_state ADD COLUMN IF NOT EXISTS crew jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Each post is written here in the read's own transaction, then sent by a retried step: a post
-- is due while `revision` is ahead of `sent_revision` and its time has come. `body` holds what
-- the words are made of, rendered in the event's language when sent; an edit bumps `revision`.
-- `claimed_until` keeps a second container off a post being sent.
CREATE TABLE IF NOT EXISTS bot_finals_posts (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  post_key text NOT NULL,
  purpose text NOT NULL,
  body jsonb NOT NULL,
  revision integer NOT NULL DEFAULT 1,
  sent_revision integer NOT NULL DEFAULT 0,
  channel_id text,
  message_id text,
  due_at timestamptz NOT NULL,
  claimed_until timestamptz,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, post_key)
);
ALTER TABLE bot_finals_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE bot_finals_posts FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON bot_finals_posts
  USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''))
  WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));
GRANT SELECT, INSERT, UPDATE, DELETE ON bot_finals_posts TO lanstage_bot_app;
