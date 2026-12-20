# Step 6 screenshot book: the bot's admin pages and its Discord answers at 390 and 1280 px

Issue #874. These are the key screens of step 6 (Bot), shot at main `b93f016` (29 November 2026). Step 6 is complete there, with its polish (#868), its health pass (#872) and #870. Each web page is shown at phone width (390 px) and desktop width (1280 px). The bot's answers in Discord are drawn in one plain Discord-like frame. Each image has one short paragraph: who uses it, when, what they do there, and which mockup of [docs/briefs/step-6-bot/](../briefs/step-6-bot/) it follows. The book is grouped by person: [the organiser](#the-organiser), [the operator](#the-operator), [people in Discord](#in-discord) and [the room](#the-room). It ends with [what was seen while shooting](#seen-while-shooting) and the lead's evaluation. The product owner reads it at the step 6 checkpoint (#873).

## How it was made

- **The pages** (O1–O9, P1) come from the artifact `demo-screenshots` of the manual Demo stack run [46202933819](https://github.com/Tammilanit/canccuplatform-next/actions/runs/46202933819). It ran on this PR's first commit `979bb04`: main `b93f016` plus the added shots (below). The Discord page shots come from the `pages` shard (`scripts/demo-screenshots-discord.mjs`, the front pass) against the CI stack's fake Discord, signed in with the CI session stub. Commands (O6) is signed in as the demo event's admin, since its feature switches need the event-admin role. Health comes from the same shard's first pass. The run as a whole failed in three shards, on shots this book does not use (see [Seen while shooting](#seen-while-shooting)); every shot used here was taken and passed its check.
- **The added shots:** the issue asks for every page at both widths. `scripts/demo-screenshots-discord.mjs` took some states at one width only, so this PR adds their twins: the refused bind at 1280 px, the archived event, the channels before Create what is missing, and the unbound page at 390 px. Every other page image is a shot CI already takes on main.
- **The answers in Discord** (D1–D10) are the bot's real payloads. The bot's own tests run its real commands, living messages and DMs against the kit's fake Discord (`lanstage_kit.testing.discord`), with fake modules that check rights the way the modules do. A small pytest plugin, `modules/bot/tests/book_dump.py`, writes down what the fake recorded in each test: every answer, every edit and every message posted or edited. `scripts/discord-frame.mjs` (with `discord-frame-step6.mjs`, its scenes) then draws those payloads in a plain dark frame, without AI, and Chromium takes the screenshot. Everything inside a bot message is the recorded payload. The frame around it is a label, taken from the mockups and the tests' own inputs: the channel's name, who used a command, the text typed into a form and the state a message shows. The tests address everyone as "Demo Player"; the frames call a crew member "Crew One", as the mockups do. The tests ran at `5f39915`, whose bot code is main's.
  - Why tests and not the stack: the CI stack's fake Discord keeps the answers, but it has no route to read them back. It also has no account linked to a Discord user, no crew rights and no Discord file host for a photo. The tests have all of these, and their transcripts are already held against mockups 07 to 10.
  - To redraw them: `LANSTAGE_BOOK_DIR=<dir> PYTHONPATH=tests pytest -p book_dump tests/test_doors.py tests/test_announce.py tests/test_photos.py tests/test_ticker.py tests/test_dms.py tests/test_living_transcripts.py tests/test_run_of_show.py tests/test_posts.py tests/test_router.py tests/test_framework.py` in `modules/bot`, against a test Postgres. Then run `node scripts/discord-frame.mjs --dumps <dir> --out <dir>` in the Playwright image of `scripts/demo-screenshots`, with `playwright-core` installed.
- **The room** (R1) comes from the same run's `screens` shard: `theming-default-screen-dashboard-chat-1920x1080`.
- **Data:** the demo events. Demo Event Two has no server and shows the setup. The archived demo event shows the archived page. The demo event is bound by `scripts/demo-screenshots-front.sql` to "Demo Community", a guild the run makes in the fake Discord. Its channels and roles are made through the page with Create what is missing, and its setup check is run again with Check again. At the end, the server is unbound with Unbind.
- **Sizes:** pages are 390 px and 1280 px wide and as tall as the page (full page). They are shown 1:1 as WebP. The Discord frames are 720 px wide. The venue screen is 1920×1080, shown here at 1280×720. It has no phone width, since it is the room's.
- **Time:** the page headers read 23:45–23:54 UTC on Saturday 28 November, the stack's own clock for the demo event. Some times the bot wrote read 00:53, the time of the run (see [Seen while shooting](#seen-while-shooting)). The Discord frames show the tests' times: 20:14 and so on, in Helsinki, as in the mockups.
- **Mockups:** "mockup NN" is mockup NN of the step 6 brief in [docs/briefs/step-6-bot/](../briefs/step-6-bot/). "The plan" is [the brief's `## Plan`](../briefs/step-6-bot.md#plan).

## Contents

| Person | Screens | Images |
|---|---|---|
| Organiser | Setup and Add to Discord; a refused bind; channels and roles before and after Create what is missing; the setup check; commands per feature; the Overview and the phone's tab menu; the archived event; unbound | [O1–O9](#the-organiser) |
| Operator | Health with the bot's part | [P1](#the-operator) |
| In Discord | Attendee commands; kind refusals; `/announce`; the announcement post; the ticker; the photo wall; the pinned board; a food order; a reminder and a DM; the test command shaped like `/finals` | [D1–D10](#in-discord) |
| The room | The Dashboard's chat, voice rooms and who plays what | [R1](#the-room) |

## The organiser

The event admin connects the event's Discord server and keeps it healthy, on the Discord page in the organiser shell (`/bot/`, the menu's Discord item). Each page below is at 390 px (left) and 1280 px (right).

### O1 · Setup and Add to Discord

| 390 px | 1280 px |
|---|---|
| ![The setup at 390 px](step6-screenshot-book/o01-setup-390.webp) | ![The setup at 1280 px](step6-screenshot-book/o01-setup-1280.webp) |

*Demo Event Two, no server bound.* The first thing an event admin sees. Four steps sit at the top: Choose the bot, Add it to your server, Channels and roles, Check. The admin picks the platform's bot (recommended, in use, "Named Demo Event Two in your server") or their own Discord application, with its ID, token and secret. Step 2's Add to Discord opens Discord's install page for the shared bot; the 1280 px shot was taken after the run pressed it and came back. "I have no server yet" is beside it. "What the bot will do in your server" says what it posts and that it never stores names. Mockup 02.

### O2 · A refused bind

| 390 px | 1280 px |
|---|---|
| ![A refused bind at 390 px](step6-screenshot-book/o02-bind-refused-390.webp) | ![A refused bind at 1280 px](step6-screenshot-book/o02-bind-refused-1280.webp) |

*Demo Event Two, back from Discord without Manage Server.* The bind came back refused. A warning leads the page: "Not bound: You need Manage Server there. Only the server's owner, or someone with Manage Server, can connect it." Step 2 is current. Mockups 02 and 15 (a state that names what happened and the one thing to do).

### O3 · Channels and roles, before Create what is missing

| 390 px | 1280 px |
|---|---|
| ![Channels missing at 390 px](step6-screenshot-book/o03-channels-missing-390.webp) | ![Channels missing at 1280 px](step6-screenshot-book/o03-channels-missing-1280.webp) |

*The demo event, just bound, setup step 3.* Each purpose is a card with what it is for and a channel picker: Announcements, Now and next, Food, Photos, Crew. Each one says "Missing". Tournaments and Match voice are grey "Not on", with "Turn on Tournaments first". Under Roles, Crew and Attendees are also missing. "9 purposes · 0 bound · 7 missing · 2 not on at this event" heads the page, with "Create what is missing" and "Next: run the check". On a desktop the cards are a grid of three. Mockup 03.

### O4 · Channels and roles, bound

| 390 px | 1280 px |
|---|---|
| ![Channels bound at 390 px](step6-screenshot-book/o04-channels-390.webp) | ![Channels bound at 1280 px](step6-screenshot-book/o04-channels-1280.webp) |

*After Create what is missing.* "Created what could be made. The cards show what is still missing." Every purpose that is on is bound to its channel (# announcements, # now-and-next, # food, # photos, # crew), and the roles to @Crew and @Attendee: 7 bound, 0 missing. The bound server's page has tabs: Overview, Channels, Commands, Check. On a phone they are one menu ("Channels 2 of 4", see O7). The 390 px shot was taken after the change, without its notice. Mockup 03.

### O5 · The setup check

| 390 px | 1280 px |
|---|---|
| ![The check at 390 px](step6-screenshot-book/o05-check-390.webp) | ![The check at 1280 px](step6-screenshot-book/o05-check-1280.webp) |

*After Check again.* "2 things to fix · checked 23:54". Now and next and Food are framed in amber: the bot lacks "Pin messages" in their channels, with the fix in one sentence ("Give the bot's role 'Pin messages' in Server settings → Roles"). The others say what they have: Announcements, Photos to the screen, Crew posts, Who plays what (the Presence intent is on) and the crew and attendee roles (the bot's role is above them). Tournaments is not on. The phone lists the two fixes first and folds the five ready ones into one card. The fake guild gives the bot's role no Pin messages, so this is the check doing its job. Mockup 04.

### O6 · Commands per feature

| 390 px | 1280 px |
|---|---|
| ![Commands at 390 px](step6-screenshot-book/o06-commands-390.webp) | ![Commands at 1280 px](step6-screenshot-book/o06-commands-1280.webp) |

*Signed in as the event admin.* "Registered in Demo Community at 00:53 · 6 commands, 2 menus", with Sync now. Names and help are in English and Finnish. One row per feature, with the event's feature switch: Always on (`/now`, `/hub`, `/privacy`, `/announce` and `/ticker` with its subcommands, checked against the Announce and Ticker rights when used), Food (`/food`, everyone), Photo wall (the two message menus, Photos right) and Who plays what (no command: counts for the screens). Turning a feature off takes its commands off the server. Mockup 06.

### O7 · The Overview, and the phone's tab menu

| 390 px | 1280 px |
|---|---|
| ![The Overview at 390 px](step6-screenshot-book/o07-overview-390.webp) | ![The Overview at 1280 px](step6-screenshot-book/o07-overview-1280.webp) |

![The tab menu open at 390 px](step6-screenshot-book/o07-tab-menu-390.webp)

*Bound and checked.* The bot's health in the crew's words, as six cards: Bot ("The platform's bot · Ready, since 23:44, named Demo Event here"), Server ("Demo Community, bound Fri 23:53"), Commands ("6 commands, 2 menus", Open Commands), Activity ("Waiting for a count. The first comes within a minute"), Posts and DMs ("Sent as they come. Nothing is waiting") and Check ("2 things to fix: Now and next · Food", in amber, Open Check). What happened lists the check, the connection, the commands and the bind. "Never shown: tokens, Discord ids, who set off a rate limit, or anyone who hid their activity." Unbind Demo Community is at the foot. On a phone the tabs are one menu with a line for each (the third image): Overview, "Six cards and what happened"; Channels; Commands; Check. Mockup 13.

### O8 · The archived event

| 390 px | 1280 px |
|---|---|
| ![The archived event at 390 px](step6-screenshot-book/o08-archived-390.webp) | ![The archived event at 1280 px](step6-screenshot-book/o08-archived-1280.webp) |

*The archived demo event, read-only.* Under the shell's "Archived. Demo Event has ended. Read only." band, one note: "Demo Event is archived. The bot reads nothing more for it, and an ended event takes no new server." Mockup 15 (Archived event).

### O9 · Unbound

| 390 px | 1280 px |
|---|---|
| ![Unbound at 390 px](step6-screenshot-book/o09-unbound-390.webp) | ![Unbound at 1280 px](step6-screenshot-book/o09-unbound-1280.webp) |

*After Unbind Demo Community.* "The server is unbound. The bot serves it no more." The page is the setup again (O1), on the demo event, so the admin can connect a server anew. Mockup 15 (Not connected).

## The operator

### P1 · Health, with the bot's part

| 390 px | 1280 px |
|---|---|
| ![Health at 390 px](step6-screenshot-book/p01-health-390.webp) | ![Health at 1280 px](step6-screenshot-book/p01-health-1280.webp) |

*Everything up.* Whoever keeps the platform running opens Health (the menu's Health) to see every part, checked every 10 seconds: 9 parts, 9 running, 0 slow, 0 down. Discord is a row of its own, "The Discord bot and its servers", Running, with its version, its answer time (12 ms) and its log name `bot`. Notifications says "Pushes and Discord posts". The phone keeps each part's name and status. The bot's health in words is the Discord page's Overview (O7, mockup 13); Health shows only whether the module answers.

## In Discord

Attendees and the crew meet the bot in the event's Discord server. Its answers to commands are private ("Only you can see this"), and each one links to the page that does the job. The bot keeps its channel posts up to date by editing them. Each frame is one channel; a frame with a state label ("after Urgent", "edited in place") shows the same message again after it changed.

### D1 · Attendee commands

![/food, /now, /hub and /privacy](step6-screenshot-book/d01-attendee-commands.webp)

*An attendee in # food at 20:14.* `/food` shows the open orders: order 3 at Demo Pizzeria, open until 20:45, 2 pizzas so far, held by Player Five; order 2 at Demo Trattoria, called in, about 20:50, "You have 1 pizza in it". Under them are Add a pizza and My order. `/now` gives Now and Next, with a Run of show link. `/hub` and `/privacy` each answer in one sentence and open their page. Mockup 07 A.

### D2 · Replies that say no, kindly

![Five refusals](step6-screenshot-book/d02-kind-refusals.webp)

*Five people, five reasons.* In a server no event connected: "This server is not connected to an event yet. Ask an event admin to connect it on the event's Discord page." With Food turned off: "/food is not on at Demo Event. Ask the crew; the command goes away within a minute." Someone with no account: "Sign in to Demo Event once to use /food", with a Sign in button. Someone without the right: "You need the Announce right for /announce. Ask an event admin." When a module is slow: "Demo Event did not answer in time. Nothing was sent. Try again in a moment." Mockup 07 B.

### D3 · `/announce`

![The form, the preview and Send now](step6-screenshot-book/d03-announce.webp)

*A crew member with the Announce right, in # crew.* `/announce` opens a form at once: Title ("Match 3 starts at 20:30") and Text, which is optional. After Submit comes a private preview: "Ready to send. This is what goes out:", the card itself, and where it goes ("Screens: all zones, info · Ticker · Discord · Push"). Level is three buttons, Info, Important and Urgent; pressing Urgent changes the level and where it goes. Then come Send now, Back and Open the composer. After Send now: "Sent to Demo Event: 'Match 3 starts at 20:30'. Edit or withdraw it in the composer." Mockup 08 A.

### D4 · The announcement post

![Sent, edited, withdrawn](step6-screenshot-book/d04-announcement-post.webp)

*# announcements, one message from sending to withdrawal.* The post as sent at 20:14 ("From the crew · on the screens until 20:19"). At 20:16 the composer moves the match to 20:40 and the bot edits the same message ("Updated 20:16 · from the crew"). At 20:18 it is withdrawn: "Withdrawn: Match 3 starts at 20:40. This announcement was withdrawn at 20:18." Nobody is pinged. Mockup 08 B.

### D5 · The ticker

![/ticker set, Keep until, status and a window](step6-screenshot-book/d05-ticker.webp)

*The crew in # crew.* `/ticker set` puts "Pizza last call at 21:00 · Quiet hours from 22:00" on every screen until 21:00, with Stop now and Keep until …. Keep until opens a one-field form, and the answer moves the end to 22:30. `/ticker status` shows the line, its end and the timed windows ("Sat and Sun 09:00–11:00 'Breakfast in the café'"). `/ticker schedule add` adds a window that repeats on Sundays. Mockup 09 A.

### D6 · The photo wall

![Send to the screen, Remove, and without the right](step6-screenshot-book/d06-photos.webp)

*# photos.* Player Two posts a team photo; the photo and its caption are the test's input, drawn as a placeholder. A crew member uses the message menu Send to the screen: "On the photo wall: 'Our team after match 2!'. It pops in for 10 seconds on zones that pop new photos", with a red Remove. Remove answers "Removed from the photo wall." Someone without the Photos right is told which right they need. Mockup 09 B.

### D7 · The pinned board in # now-and-next

![The board at 19:02, 20:14 and 23:30](step6-screenshot-book/d07-board.webp)

*One pinned message, edited in place through Saturday evening.* At 19:02: Now, doors open; Next, 19:30 Match 2; Food, nothing open. At 20:14: Match 3 on the stage, 21:00 Pizza last call, "order 3 open until 20:45 · order 2 on the way". At 23:30: quiet hours until 08:00, breakfast at 09:00. Each version's footer says "Edited HH:MM · the run of show, live". Mockup 10 A.

### D8 · A food order in # food

![Order 2 from open to done](step6-screenshot-book/d08-food-order.webp)

*Order 2, one message from open to done.* The message is edited in place, with a four-step line (● open ○ closed ○ called in ○ here). It goes through "Open until 20:08 · 3 pizzas · held by Player Two" with Add a pizza; "Last call: closes 20:08 · 6 pizzas"; "Called in · about 20:50 · 7 pizzas" with My order; "It's here · pick up at the café counter"; and last "Done · 9 pizzas handed out". Counts and the holder only: no other names. Mockup 10 B.

### D9 · A run-of-show reminder, and a DM

![A reminder in # announcements, then a DM](step6-screenshot-book/d09-reminder-and-dm.webp)

*Before an item starts, and when the pizza is here.* The run-of-show post: "Starts in 10 minutes · Doors open · 12:00 · café and hall". Then a direct message, the kind Notify asks the bot to send to someone who chose Discord DMs: "It's here. Pick it up at the café counter", with an Open button to the order. Mockup 10 C and the plan's D12 (the platform decides who is told; the bot only delivers).

### D10 · `/finals`: the test command shaped like it

![The framework's /trial: register, confirm, form, expiry](step6-screenshot-book/d10-trial-like-finals.webp)

*Not `/finals`.* Step 6 has no `/finals`: the Finals track builds it on step 6's command framework (the plan, What `/finals` needs from the framework). The framework's tests prove what it needs with a test command shaped like it, `/trial` (`modules/bot/tests/trial.py`), and these are its real answers. A status line with Open the page, Register and Another name. Register asks "Register for this season?" with Yes and No, and No answers "Nothing was sent." Another name opens a name form; Submit gives "Registered as Champion." A provider's link that ran out becomes "This link has expired. Run /trial again." An old button answers "This button is old. Run the command again." There is no Withdraw: that is `/finals`' own, with the season's states and the link-only replies.

## The room

### R1 · The Dashboard: chat, voice rooms and who plays what

![The Dashboard with chat at 1920×1080](step6-screenshot-book/r01-dashboard-chat.webp)

*The main hall's screen, default theme.* What everyone in the hall sees on the Dashboard layout. Chat · 24 h is the server's messages per hour, counts only, with its peak (126 at 13:00). Voice Rooms lists the busy public rooms with how many are in each. Playing Now has Demo Game, Demo Racer and Demo Quest with trend arrows, plus Other games. Right Now has online, in voice and checked in, with peaks. Beside them are the coming item and Now and Next. No name is shown anywhere. The counts are sample data that the screen shots hand the page (`modules/screen/test/stack/handed.mjs`), as the bot's counts will bring them. The CI stack's fake Discord has no members to count. Mockups 12 and 16.

## Seen while shooting

Not fixed here (out of scope); for the lead to sort into issues.

**The organiser**
- **No Roles and rights tab (mockup 05):** the bound page has four tabs (Overview, Channels, Commands, Check); mockups 03 to 06 and 13 draw five. Rights from roles come with #763 on the Go-public track (the bot's README), so the book has no image of mockup 05.
- **Edge states not shot (mockup 15):** the page has words for a refused own-bot token, a server that removed the bot, Discord down and a missing Presence intent (the bot's README, The Discord page). No shot reaches them: the shard covers not connected (O9), a refused bind (O2) and archived (O8).
- **O8, archived, no next step:** the page shows one note and no action. Mockup 15 offers "Clone into the next event" and says unbinding and clearing the bot still work. The archived event's menu also has no Discord item: it ends at People.
- **O6, O7, times out of order:** the header clock reads 23:54, but Commands says "Registered … at 00:53". What happened lists 23:54, 23:44, 00:53, then Fri 23:53, and the Server card says "Bound Fri 23:53" on an event of Sat 28 – Sun 29 Nov. The commands time looks like the run's real clock, beside the stack's clock for the demo event.
- **O1 at 1280 px, the menu starts low:** on the setup shot the shell's menu begins about a third of the way down the sidebar, with empty space above Run the event. On O2 (the same event and width) it starts at the top. O1 is shot after Add to Discord's page is opened and left with Back. O1's menu also has an Integrations item that O2's does not.
- **O4, the notice after Create:** "Created what could be made. The cards show what is still missing." is shown with 0 missing, so it reads as if something were left.
- **O3, O4, the count:** "9 purposes" counts the two roles, which sit under their own Roles heading.
- **O6 against mockup 06:** Announcements and Ticker have no rows of their own: their commands are in Always on, with the rights in one cell ("Announce right · Ticker right").

**The operator**
- **P1, the bot's state:** Discord's row says only Running. It does not say whether the shared client is ready or connecting (which the Overview's Bot card says) and does not link to the Discord page.
- **P1, Food is missing:** the 9 parts have no Food (pizza), though Food is in the menu and its pages answer. Admin's `LANSTAGE_HEALTH_TARGETS` in `deploy/compose.yml` names no `pizza`.

**In Discord**
- **D1, `/now`:** two lines (Now, Next), where mockup 07 has a third, Then. Its Run of show button opens the hub (`/notify/`), not the run of show.
- **D2, no right:** the reply does not list the person's roles ("Your roles: @Attendee" in mockup 07 B); roles come with #763.
- **D3 against mockup 08:** the form has no optional Template. The preview's level is three buttons, not a picker, and there is no Where ("4 of 4"). The preview's line says "Discord" where the mockup names "# announcements".
- **D5, status:** no "Set by Crew One" (mockup 09 A: "Set by Crew One · until 21:00"); the answer says only "until 21:00".
- **D6, no author:** the answer quotes the caption but names nobody. Mockup 09 B says "by Player Two", the author's platform name, which the wall shows.
- **D8, a fifth state:** after "It's here", the message turns into "Done · 9 pizzas handed out", which mockup 10 B does not draw.

**The run**
- **The full-tier run failed in three shards, on shots this book does not use:** `agenda-gap-phone` (`/agenda/`, a 5 s wait timed out) in `pages`, and the screens' full-screen announcement shots `theming-default-screen-ann-full-{enter,beat,minute}-1920x1080` (2 readability problems each) and `theming-level-up-screen-ann-full-*` (1 each) in `screens-1` and `screens-2`. The nightly run of 28 November (46135736597, at `786fd21`) passed. This PR changes only the Discord shard's list.

## Lead's evaluation

**Verdict.** Step 6 works, and it looks like the product. The Discord page is the best setup flow we have. It has four plain steps, cards that name what is missing, and a check that gives each fix in one sentence. The bot's answers in Discord are short, private and kind, and each one links to the page that does the job. The living messages edit in place and name nobody beyond an order's holder. The venue Dashboard is the liveliest screen so far. What falls short is small: announcements look the same at every level, one layout bug, a few dead ends and wording slips, and times that disagree. In my view step 6 needs one small polish package before `checkpoint-ok`. It is listed at the end.

### The organiser on the Discord page: good, with a few rough edges
- **Good:** The setup (O1) makes the choice plain: the platform's bot is recommended and in use, and your own application is beside it with where to find each value. Channels and roles (O3, O4) are one card per purpose, each with what it is for, and the ones that are off say what turns them on. The check (O5) frames only the two problems in amber and gives each a one-line fix. On a phone it folds the five ready items into one card, which is exactly amendment 3. Commands (O6) shows one row per feature with its switch and its rights. The refused bind (O2) and unbound (O9) say what happened and the one thing to do. All of it sits cleanly in the shell at both widths.
- **Falls short:**
  - **O1 at 1280 px:** the shell's menu starts a third of the way down the sidebar, with an empty area above Run the event. O2, on the same event and width, is right. This is a layout bug, seen after coming back from Discord's install page.
  - **O7, the Overview:** six equal boxes. On a phone that is a long scroll of mostly-green cards to find the one amber one. What happened is also a box per line. Amendment 3 asks for cards only where they help. The phone could lead with what needs doing (as O5 does) and fold the healthy parts into one line, and What happened could be a plain timed list.
  - **O8, archived:** a dead end. Under the archived band the page still says "Connect your event's Discord server. About five minutes.", then one note, then nothing. Mockup 15 offers Clone into the next event. The archived menu has no Discord item, so nothing in the menu is highlighted.
  - **O4, wording:** "Created what could be made. The cards show what is still missing." shows with 0 missing, so it reads as if something were left. "9 purposes" (O3, O4) counts the two roles, which sit under their own Roles heading.
  - **O6, O7, times:** "Registered 00:53" and "Bound Fri 23:53" sit beside a 23:54 clock on a Saturday–Sunday event, and What happened lists 23:54, 23:44, 00:53, Fri 23:53. Either the demo clock or the bot's times are wrong. Find out which, and fix whichever it is.

### The operator: good, with one gap
- **Good:** Health (P1) gives Discord its own row in the same table as every other part, with its answer time and log name.
- **Falls short:** Food is missing from the 9 parts (admin's health targets name no `pizza`). Discord's row says only Running. It could link to the Discord page's Overview, where the bot's real state is.

### People in Discord: good, except levels look alike
- **Good:** Every answer is private, short and ends in a link button (D1). The refusals (D2) are the best writing in the step: each says why and what to do, with no error codes. `/announce` (D3) opens its form at once, previews exactly what goes out and where, and confirms in one line. The board (D7) and the food order (D8) are one message each, edited in place through the evening. The ticker (D5), the photo wall (D6) and the DM (D9) follow their mockups.
- **Falls short:**
  - **Every embed has the same blue bar (D3, D4).** An Urgent announcement looks like an Info one, and a withdrawn one looks live. Urgent should be red, Important amber, and Withdrawn grey (with the title struck or dimmed), so the channel reads at a glance. The same colour language fits the food order's states (D8).
  - **`/now` (D1):** it has two lines where mockup 07 has three (Then is missing), and its Run of show button opens the hub, not the run of show.
  - **Names:** `/ticker status` (D5) does not say who set the line ("Set by Crew One"), and the photo answer (D6) quotes the caption without its author, which the wall itself shows.

### The room: good
- **Good:** The Dashboard (R1) is what the screen-energy bar asked for. It has a chat-per-hour bar chart with its peak, busy voice rooms, games with trend arrows, and online, in voice and checked in with their peaks. It shows counts only, and no names anywhere.

### For the Finals track
D10 is the framework's `/trial`, not `/finals`. It asks "Register for this season?" before registering. The legacy `/finals` registers at once and asks Yes/No only on Withdraw. So that `/finals` works exactly like the legacy one (the product owner's rule, #161), it must not copy that confirm.

### The polish before `checkpoint-ok` (proposed)
1. Announcement and order embeds coloured by level and state: Urgent red, Important amber, Withdrawn grey (D3, D4, D8).
2. O1's sidebar menu starting low at 1280 px.
3. Health: add Food, and link Discord's row to the Discord page (P1).
4. `/now`: add Then, and point Run of show at the run of show (D1).
5. Archived event: Clone into the next event, no "Connect…" subtitle, and a Discord menu item (O8).
6. The Overview on a phone: what needs doing first, the healthy parts folded, What happened as a plain list (O7).
7. Wording: the Create notice at 0 missing, the purposes count leaving out roles, "Set by" on `/ticker status`, and the photo's author (O3, O4, D5, D6).
8. Times: make the bot's registered and bound times agree with the event's clock (O6, O7).

**Later, not for this gate:** the Roles and rights tab and the replies that list your roles (#763, Go public), shots of the remaining edge states (mockup 15), and `/announce`'s Template and Where (mockup 08), which belong with the composer.
