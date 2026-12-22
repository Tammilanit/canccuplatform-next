-- Additive (#1469): an incident whose `admin.alert.opened` went into the storm digest (contracts/
-- bot.md, Alerts in Discord, Caps) has no first post yet: `ping_owed` hands the role's mention on
-- Down to its first message of its own, which a later event posts.
ALTER TABLE bot_alert_posts ADD COLUMN IF NOT EXISTS ping_owed boolean NOT NULL DEFAULT false;
ALTER TABLE bot_platform_alert_posts ADD COLUMN IF NOT EXISTS ping_owed boolean NOT NULL
  DEFAULT false;
