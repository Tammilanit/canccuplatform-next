# Step 10: alerts in Discord beside frame 04 (#1303)

What the crew see, plan against build, for the product owner's accept of #1303. The Discord shots are the bot's real payloads: its own tests recorded them (`modules/bot/tests/book_dump.py` on `test_alerts_discord.py` and `test_platform_status.py`), and `scripts/discord-frame.mjs` draws them with the scenes in `scripts/discord-frame-step10.mjs`. The frame is a plain Discord-like look, not Discord's own. Channel names, the role's name ("Crew on duty") and who used a command are the frame's labels; the clock is the tests' (10:00 UTC). The Alert settings shots are the CI shots of the same names (`scripts/demo-screenshots-health.mjs`), taken here on a local demo stack.

To draw them again: `LANSTAGE_BOOK_DIR=<dir> PYTHONPATH=tests pytest -p book_dump tests/test_alerts_discord.py tests/test_platform_status.py` in `modules/bot`, then `node scripts/discord-frame.mjs --dumps <dir> --out <dir> --scenes ./discord-frame-step10.mjs` in the Playwright image.

## Frame 04 · Alerts in Discord

Mockup: [04-discord.svg](../briefs/step-10-admin-operations/04-discord.svg).

| Shot | Frame | What matches | What differs |
| --- | --- | --- | --- |
| [pvb-04-down](step10-alerts-in-discord/pvb-04-down.png) | A, State: Down | One message; the role's mention (`@Crew on duty`, only that role may ping); a red bar; the title; "Down since …" and "Not acked yet."; Since and State fields; Acknowledge, Mute 1 h, Open in admin ↗ | The frame's Zone field: the events carry no zone, and the title names the screen or zone ("Main hall screen 2 is dark") |
| [pvb-04-acked](step10-alerts-in-discord/pvb-04-acked.png) | A, State: Acked | The same message edited in place; who acked, by name ("@Player Two is on it: "Going to the PC""), a mention that pings nobody; Acknowledge gone, Mute 1 h and Open in admin kept; State "Down, acked"; the role's mention off after the first post | The frame's separate Acked field: who and the note are in the text |
| [pvb-04-back](step10-alerts-in-discord/pvb-04-back.png) | A, State: Recovered | The same message edited: green bar, "… is back", "Back after 5 min. Nothing more to do.", "Acked by @Player Two.", only Open in admin | The frame's "Was down 21:29 – 21:41" field: Since and "Back after N min" say it |
| [pvb-04-reminder](step10-alerts-in-discord/pvb-04-reminder.png) | B | A reminder is a reply under its incident's message, pinging nobody: "Reminder: still down, since 09:58 (2 minutes ago). Nobody has acked yet." | The frame's reminder carries a second line with a count ("9 reconnects so far"): the events carry no count. Frame B's note posts the recovery as a new message; the plan (exit criterion, slot 1) edits the message to "back after N min", as built |
| [pvb-04-digest](step10-alerts-in-discord/pvb-04-digest.png) | Foot, O3 | The tenth new message in 10 min, then one digest for the rest, its count edited in place ("3 more alerts in the last 10 min. Open Health for each of them.") | — |
| [pvb-04-status-event](step10-alerts-in-discord/pvb-04-status-event.png) | D, the event's view | `/platform status` in an event's guild: only the asker sees it; "Demo Event: 12 need you"; at most ten incidents, each with its state, since when and acked; "… and 2 more on Health."; whether alerts are sent now; Open Health ↗ | The frame's part lines ("Screens: 4 of 5 online", "Discord bot: connected", "Food, notifications, storage: ok", "Platform: ok"): admin's API gives the bot the incidents, not the parts (Follow-up) |
| [pvb-04-status-platform](step10-alerts-in-discord/pvb-04-status-platform.png) | D, the stack's view | In the platform guild: each part not ok, the live events, the open platform incidents, the version, whether platform alerts are sent now; Open stack health ↗; only the asker sees it | The frame's "Slowest answer" and "deploy hold" lines (Follow-up) |
| — | C, the webhook | Not drawn here: admin's fallback sends the same embed from the same words (`lanstage_kit.alert_message`), with Open in admin as its only button (`modules/admin/tests/test_alert_delivery.py`) | The frame's "Ack in admin ↗" label: the webhook's link says "Open in admin", as the bot's |
| — | C, an unknown user | Not drawn here: the built sign-in answer (`modules/bot/tests/test_platform_alerts.py`) | — |

Changed in this round so the shots follow the frame: an ack names the person; a recovery's title says "… is back" (admin's `admin.alert.recovered` carries it); an edit takes the role's mention off; `/platform status` says "12 need you", a time of day, and "Alerts are not sent now".

## plan-alert-settings · Where alerts go

Mockup: [plan-alert-settings.svg](../briefs/step-10-admin-operations/plan-alert-settings.svg).

| Shot | What matches | What differs |
| --- | --- | --- |
| [pvb-plan-alert-settings-where-1280](step10-alerts-in-discord/pvb-plan-alert-settings-where-1280.png) | Where alerts go first, above What alerts, with a rule between; "Down alerts mention the role; everything else only posts."; Discord channel `#crew-alerts`, "From the bot's binding · Change on the Discord page ›"; Mention on Down `@Crew on duty`, "A role the crew already manages"; Fallback webhook: a Set badge, "ends in …k9Qe", who set it and the day; Replace and Remove in one row | No "Test it" and no "last used": not in #1303's criteria (Follow-up). The channel and role are text, not read-only boxes. A new address is typed in a password field, as the webhook's write-only rule has it. "Set on 21 Dec" here: the CI session's account has no name |
| [pvb-plan-alert-settings-where-390](step10-alerts-in-discord/pvb-plan-alert-settings-where-390.png) | The same at 390 px, each label over its value as in frame B | As above. The phone bar over the page is the full-page capture's, as in the other phone shots |
