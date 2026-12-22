# Step 12 brief: Living screens and live data

The step was called Feeds and LAN display until its plan (#1499); the research pack below keeps that name. The plan comes first: [Plan](#plan).

Refreshed against main at 105e2eb31f4c3abf05959e4f7879b2eaea4c7294 (2026-12-19, #1308).

> **What the refresh changed.** The pack was written before most of the screen work of steps 6, 7 and 8 (Games). [Where step 12 starts](#where-step-12-starts) and [the step's honest size](#the-steps-honest-size) are rewritten against main, each claim with the file or issue that shows it; each key flow and mockup says what main already does ([Every mockup](#every-mockup)); the [question bank](step-12-feeds-lan-display/questions.md#refreshed-against-main) marks what main answered. Two decisions recorded since then change the pack's premises: [0033](../decisions/0033-nothing-migrated-only-the-token-moves.md) (nothing is migrated: #389 and its import are closed) and [0034](../decisions/0034-names-are-public.md) (nicks are public; privacy never keeps a nick off a screen and nobody leaves a count). The roadmap now numbers Games step 8 and Finals step 9 ([roadmap](../roadmap.md), #1279); this pack uses those numbers. The directions, the recommendation and the mockups are kept; mockups 02 and 11 (panels 4 and 5) are redrawn because main or 0034 now does what they show differently. The proposed issue changes and exit criteria below are the original proposals; [What main overtook](#what-main-overtook) says which of their items are built.

The research pack for the product owner's brainstorming session on [step 12, then Feeds and LAN display](../roadmap.md#12-living-screens-and-live-data) (epic #63), issue #168. It follows the [outline of a research pack](README.md#outline-of-a-research-pack) and is built like [step 5's pack](step-5-pizza.md). After this merges, the lead runs the session over as many rounds as it takes, writes the final plan into this brief (`## Plan`) and rewrites the step's issues; the product owner accepts the plan before any build starts.

> **Source update (2026-11-20, #677).** The [canccubot](../legacy-inventory/canccubot.md), [mini tourney](../legacy-inventory/thefinals_mini_tourney.md#refresh-2026-11-20) and [canccuplatform](../legacy-inventory/canccuplatform.md#refresh-2026-11-20) inventories were refreshed; what this pack read on the trackers and the stats push is unchanged. For the finals cards and the tourney watcher, with no decision of this pack changed:
> - The watcher's season posts no longer carry a link; they point to `/finals`. It still pushes the open season to the site with the plain season link and registered/capacity counts (players, not teams, in individual mode), and reads the tourney with a bearer through its new read gate; the tourney's stream now sends a ping every 30 s, and seasons gained the state `cancelled`.
> - [L11](step-12-feeds-lan-display/questions.md#l11-the-finals-cards-look): the public tourney pages now show nothing without a session from a `/finals` link, so a QR on the "season open" card that opens the season page would land on a sign-in note. On the platform the QR goes to the hub; worth saying when the cards are drawn.
> - [D12](step-12-feeds-lan-display/questions.md#d12-the-finals-cards-which-step-builds-them): unaffected; the cards still wait for the Finals track's events.

**In this pack**
- This file: goal, what was read, where step 12 starts, how others solve it, three directions and the recommended one, the key flows, port / drop / invent, proposed issue changes and exit criteria.
- [step-12-feeds-lan-display/questions.md](step-12-feeds-lan-display/questions.md): the question bank, 68 questions in six themes (refreshed: what main answered is marked), each with options and a recommendation. IDs (U2, D4, …) are used throughout.
- [step-12-feeds-lan-display/](step-12-feeds-lan-display/): 11 SVG mockups, drawn new, with the demo event only. GitHub shows them inline below. Screens are drawn in the demo theme's "Demo night" colours at 1920 × 1080 (no text under 33 px); organiser pages in the dark organiser shell of the [step 4 polish](step-4-polish/README.md) at 1280 px and 390 px, with grids as [design amendment 3](../design/README.md#3--grids-scale-with-their-content-2026-11-19) sets them. Each sheet states its use case.
- Five frames for the plan, `plan-v-*.jpg` in the same folder: the living layout's shapes, made with the real player ([The living layout](#the-living-layout)).

## Plan
The product owner answered every question of this pack on 2026-12-22. Most were taken as the refreshed pack recommends; eight were asked anew, because there is no LAN display any more or main had moved: U2, U3 and L2 as the living screen's shapes, which screens change over and how often the shape changes, and U4, U5, U8, L6 and P2 in plainer words. Each answer is in [the question bank](step-12-feeds-lan-display/questions.md#answered-2026-12-22). This plan turns the answers into the step's design and its six packages. The product owner accepts it by accepting this PR. It bounds the step's build: each issue's Room to design is measured against it ([0026](../decisions/0026-briefs-are-research-packs.md)), not against the pack's recommendations below. The research below stays as it was, with short pointers where the answers overrode it.

### The product owner's words
- **No LAN display:** "LAN display is whatever is displayed on the screen." No page, no LAN board layout, no night scene that switches to one.
- **One living layout:** Pulse and Dashboard are nearly the same and "just divide the screen to different blocks"; they become one layout, "dynamic and living", whose shape follows what is going on.
- **Every shape:** "I want it to have all possibilities, including the current Dashboard look that has six boxes."

### Direction
**C, the living venue** (P1), as the pack recommends, with one change: the LAN board is gone, and the living layout takes its place and Pulse's and the Dashboard's. The step is called **Living screens and live data** ([roadmap](../roadmap.md#12-living-screens-and-live-data)). In design principle 7 below, read "the living layout" for "the LAN board".

### What the answers changed
Against the pack's recommendations, flows and sheets:
- **The LAN board is replaced by the living screen** (U2 A with the note). U1, U6, L1 and D13 keep their answers with the living screen in its place: the hall sees guest information only, venue staff get a screen like any other, it wears the event's theme. U3's night scene preset and L2's six boxes on a board are dropped; their questions were asked anew. Drawings [04](step-12-feeds-lan-display/04-a-saturday.svg) and [05](step-12-feeds-lan-display/05-lan-board.svg) are **replaced** by the frames below, not redrawn.
- **The shape changes calmly** (L2 A): only when a box changes turn anyway, and at most once in 10 minutes, a setting on Settings → Screens. A big moment (a hot game, a called match, a milestone) takes over at once, as today, and hands back.
- **Every Pulse or Dashboard screen changes over by itself** (U3 A); a screen whose boxes somebody set by hand keeps them until the crew lets go. The crew can hold any shape on a screen, Hero, Split and Ambient included.
- **Names on Playing now, on by default** (U4 A, D16 A): a few nicks and "+3" under each game, for everyone playing, signed in or not ([0034](../decisions/0034-names-are-public.md)); a screen can switch them off; voice rooms stay counts. The pack's opt-in per zone is dropped.
- **Plain words for the marks** (L6 B): BUSY on a voice room with 5 or more people, "+12 in 10 min" on Right now when 5 or more come online in 10 minutes; never VOICE or SPIKE. The limits are settings (O7), each mark can be switched off, at most one mark in a box. HOT stays the games module's surge (D15).
- **Two more milestones** (U8 A): people in voice and players in one game ("20 of us in Demo Racer"), each kind with its own switch, today's two included.
- **Live data is a short list** (U5 C), not drawing 09's nine cards: problems first, one line each in plain words with a link to the fix, everything that works folded into one line. It is drawn first and built after the product owner's OK.
- **E3 B and E4 B:** a young graph waits instead of saying "Collecting…", and everyone counts with no minimum, as main and 0034 already do. Nothing to build.
- **Risk normal for every package** (P4): names are public and nothing is imported ([0033](../decisions/0033-nothing-migrated-only-the-token-moves.md)), so the pack's high class for names and the history has nothing left to cover. A package that changes how something looks is accepted by the product owner.

### The living layout
One layout in place of Pulse and Dashboard, on the 12 × 12 grid. Its shapes, as the product owner saw them on 2026-12-22, made with the real player and today's real boxes in the demo theme Synthwave (only the shapes are new; shown at 1600 px wide, drawn at 2560 × 1440 and 1080 × 1920):

| Shape | Boxes on the 12 × 12 grid | When | Frame |
|---|---|---|---|
| One big | hero 8 × 10, two beside it (4 × 6, 4 × 4) | something stands out: a match, a hot game, new photos | [plan-v-big.jpg](step-12-feeds-lan-display/plan-v-big.jpg) |
| Busy | hero 8 × 6, 4 × 6 beside it, three of 4 × 4 under them | a lot is live and one thing leads | [plan-v-busy.jpg](step-12-feeds-lan-display/plan-v-busy.jpg) |
| Six boxes | six of 4 × 5, today's Dashboard | a lot is live and nothing leads | [plan-v-six.jpg](step-12-feeds-lan-display/plan-v-six.jpg) |
| Quiet | hero 7 × 10, two of 5 × 5 | late, or little is live | [plan-v-quiet.jpg](step-12-feeds-lan-display/plan-v-quiet.jpg) |
| On its side (9:16) | the same rules, boxes stacked | any of them | [plan-v-side.jpg](step-12-feeds-lan-display/plan-v-side.jpg) |

**One big**, at 20:15, a game surging:

![One big: the hot game in the hero, Playing now and the run of show beside it](step-12-feeds-lan-display/plan-v-big.jpg)

**Busy**, at 21:40, a lot live and Playing now leading:

![Busy: Playing now wide, the run of show beside it, the graph, voice rooms and top games under them](step-12-feeds-lan-display/plan-v-busy.jpg)

**Six boxes**, at 19:10, a lot live and nothing leading, today's Dashboard:

![Six boxes: Playing now, the graph, voice rooms, top games, Right now and the run of show](step-12-feeds-lan-display/plan-v-six.jpg)

**Quiet**, at 01:30, little live:

![Quiet: Playing now large, Right now and the run of show beside it](step-12-feeds-lan-display/plan-v-quiet.jpg)

**On its side**, a 9:16 TV at 21:40:

<img src="step-12-feeds-lan-display/plan-v-side.jpg" alt="On its side: Playing now, the next items, voice rooms and Right now stacked" width="540">

The exact rule that picks a shape from what the server already knows, how every screen and replica agree on it, and how it fits `hero_region`, showcases, waiting boxes, the pool's shares, box settings per layout, scenes and theme layouts, are settled in #1496's own plan (`docs/plans/issue-1496.md`), which the lead accepts before its build.

### The packages
Six packages, one issue each, all risk normal; additive contract parts ship with the code that uses them ([0029](../decisions/0029-additive-contracts-ship-with-consumers.md)). Two open Screen issues outside this set come first: #1486 (every on-screen time an organiser setting) for all of them, and #1491 (Studio and the page bar follow the event's own times) for the living layout.

| # | Package | What it holds | Questions | Waits for |
|---|---|---|---|---|
| 1 | #1493 numbers you can trust | "as of" after 2 minutes without a count and hidden after 15; no zero, rush, peak or record from a Discord outage; each feed's lag in `/health`; the tournament's read measured, cached only if the numbers ask; a demo feed of bot and tournament events | E1, E14, O2, O3, O4, E12 | #1486 |
| 2 | #1494 names on Playing now | the bot's member and module reads name everyone playing; Playing now shows names by default, a screen can switch them off; the hub's game pages show who plays now | U4, D16 | #1486 |
| 3 | #1495 the tournament's last gaps | heats' progress; the countdown's game art and teams left, catalogue covers on the phases; a quiet "corrected"; a cancelled session struck through for a minute; a box tied to one tournament | D9, D10, E7, E8, L9, E9 | #1486 |
| 4 | #1496 one living layout | the shapes above, both ways up, on new and existing Pulse and Dashboard screens; the 10-minute setting; hold any shape from Studio and the crew's remote, with the shape playing now and why; Top games' leader with its cover; Top games and Today in numbers in the spotlight, with hours played | U2, U3, L2, L1, L8, U9 | #1486, #1491, its plan |
| 5 | #1497 busy marks and milestones | BUSY and "+12 in 10 min" with their settings and switches; milestones for people in voice and one game's players; a switch per kind | L6, O7, U8, D15 | package 1 |
| 6 | #1498 why is this box empty? | the short Live data list, PC and phone, with a line for no Discord server, a late or down feed and a module switched off; "Preview with sample data" in Studio, never on a real screen | U5, E2, O8, O3 | package 1, its drawing |

Packages 1, 2 and 3 start once #1486 merges, in parallel; 4 once its plan is accepted; 6 once the product owner has seen its drawing (P2 A).

**Done means** (P3 A): on the demo stack each live box follows its news within about a second (a stack test and CI screenshots), the living layout reaches every shape both ways up and back, and the real counts are right on the test server with the real bot.

### Out of step 12
The finals cards (step 9, Finals, with its events: D12, L11); a public live link or stream overlay (P7, an idea for later); records across a series (U10, an idea for later); names in voice rooms and leaders by play time (U4); new sounds (L12); a night scene preset (U3, replaced by the quiet shape); drawing 09's nine-card Live data page (U5). Pizza needs nothing more (P6).

## Goal
Live data on the screen ([roadmap](../roadmap.md#12-living-screens-and-live-data)). The roadmap's "In it": wire pizza, tournament and bot events into Screen; the LAN display page comes last. Exit: live data on the Main screen.

The epic's only build issue so far is #389 (the bot's presence, voice and game history, from the legacy event site into the platform, for the statistics widgets; high risk, tier plan). This pack treats it and the roadmap's text as input ([P2](step-12-feeds-lan-display/questions.md#p2-the-issue-set)).

*Refresh:* #389 is closed: [0033](../decisions/0033-nothing-migrated-only-the-token-moves.md) dropped the import (#1071, #1073), and the history it was for is in the bot since #917 (see below). Epic #63 has no open build issue, and no step 12 plan issue exists yet ([P8](step-12-feeds-lan-display/questions.md#p8-the-plan-issue)).

## What was read
- **Decisions:** [0022](../decisions/0022-product-vision.md) (the screen is the heart: a "Pulse" screen, push-driven, composed of widgets, with Moments at the peaks and a QR handoff; no offline-first player; the large event of 1,000–2,000), [0027](../decisions/0027-product-decisions-2026-11-07-08.md) (raw presence deleted 30 days after archiving, other personal data anonymised after 12 months; check-in never mandatory; finals and games as separate concerns), [0010](../decisions/0010-scope.md) (no embedded pages, no frame protocol), [0018](../decisions/0018-ticker-manual.md) (the ticker is manual), [0013](../decisions/0013-multi-tenant-core.md) (every singleton per tenant), [0020](../decisions/0020-best-of-old-freely-new.md), [0025](../decisions/0025-finals-and-games-modules.md), [0026](../decisions/0026-briefs-are-research-packs.md) and [0029](../decisions/0029-additive-contracts-ship-with-consumers.md).
- **The roadmap:** [step 12](../roadmap.md#12-living-screens-and-live-data), steps 5–7, the Finals and Games tracks, the porting table's "LAN display views last (step 12)", and order change OC2.
- **Legacy inventories:** the [signup site](../legacy-inventory/signup-site.md) (D1–D16: the LAN display page, its views, the alive chrome, the stats fold, the URL thresholds; P11, T10, T12; known problems 1, 7 and 23), [canccubot](../legacy-inventory/canccubot.md) (the presence, voice and game trackers, the stats history push, open question 8 on the legacy bot data), [canccusignage](../legacy-inventory/canccusignage.md) (the adapter snapshot that "becomes events, step 12"), the [summary](../legacy-inventory/README.md) (flows 2, 4, 5 and 7; N16, the widget library; N7, the event report).
- **The legacy itself** (read-only): the LAN display's pure helpers (the alive thresholds and their defaults, the trend window, the finals card phases) and its two mockups.
- **Contracts it builds on:** [screen.md](../../contracts/screen.md#widgets) (every widget type and its view-model, trend arrows, peaks, names on a screen, reading other modules as a module, one source two surfaces, what Screen consumes), [events.md](../../contracts/events.md) (the tournament and bot outlines), [bot.md](../../contracts/bot.md#who-plays-what) (who plays what, live only, opt-out), [games.md](../../contracts/games.md#surges) (the catalogue, covers, surges), [moments.md](../../contracts/moments.md#built-in-rules-d7-d8) (the built-in rules, the presets, the `milestone` trigger, scenes that set a layout), [finals.md](../../contracts/finals.md) (the provisional provider stub, no events yet), [tenants.md](../../contracts/tenants.md#privacy-and-retention) (privacy and retention).
- **Briefs and design:** step 3's pack (Pulse, "the LAN display page is step 12", the now-playing board's module path), step 4's storyboards (the 24 presets, Record crowd, Hot game), step 5's plan ("food on the screens and in alerts"), the [design guideline](../design/README.md) with its three amendments, [widgets.md](../design/widgets.md) ("New in this proposal" and "Proposals for later") and the [experience map](../design/experience-map.md) ("Tournament … wired to screens in step 12", "Bot … plus #389 in step 12").
- **The epic and its issues:** #63, #389; the bot's #122 and #125 (step 6) and the tournament's #128 (step 7), whose out-of-scope lines name step 12.

## Where step 12 starts
Checked against main at 105e2eb3. Most of what this pack first listed for step 12 was built by steps 5–8 and their follow-ups: every feed now reaches Screen. What is left is the **LAN board**, the organiser's **Live data**, the **VOICE and SPIKE chips**, **honest freshness** and **outage-proof counts**, a **demo feed**, and a handful of half-built fields ([mockup 02](step-12-feeds-lan-display/02-feed-map.svg), redrawn). Paths are from the repo root; line numbers are at 105e2eb3.

**Built** means on main and live on the screens; **half** means a part is on main and a named part is not; **left** means nothing of it is on main.

| Feed | Its emitter | On main | State | Left for step 12 |
|---|---|---|---|---|
| Food (`pizza.order.*`, `pizza.item.*`) | pizza, step 5 | `food_status` live, hidden with `pizza.enabled` off (`contracts/screen.md:120`, `modules/screen/src/compose/state.ts:176`, #678); food chips in the header (`compose/chips.ts`, #1088); full-screen "Pizza is here" and the box's "arrived" card (`modules/moments/src/rules-pizza.ts:158`, `compose/food-view.ts:40`, #1184, #1238) | built | Nothing ([P6](step-12-feeds-lan-display/questions.md#p6-pizza-leaves-step-12)) |
| Presence counts (`bot.presence.counted`) | bot, step 6 (#122) | Screen consumes it (`modules/screen/src/push/hub-events.ts:61-70`) into `stats` (Right now) with trend arrows and 24-hour peaks (`compose/stats.ts`); counts kept 24 h in Valkey (`stats.ts:72-75`). `today_numbers` plays at wind-down without hours played (`contracts/screen.md:214`) | half | Hours played in `today_numbers`; no trust guard while Discord is down: the minute tick does not check the client is ready (`modules/bot/src/lanstage_bot/feeds.py:136-153`; [E14](step-12-feeds-lan-display/questions.md#e14-a-discord-outage-looks-like-an-empty-hall)) |
| Voice (`bot.voice.counted`) | bot, step 6 | `voice_rooms` live: up to 6 public rooms, counts and moves only, from the event or `GET /internal/bot/presence/voice` (`compose/bot-live.ts:99-111, 176-200`; `contracts/bot.md:235`; #857, #1030) | built | The VOICE chip ([L6](step-12-feeds-lan-display/questions.md#l6-the-legacy-alive-chrome-chips-pulse-strip-cover-wash)) |
| Who plays what | bot, step 6; games, step 8 | `now_playing` ("Playing now") live from `GET /internal/bot/presence/playing` (`modules/bot/src/lanstage_bot/presence_paths.py:115-148`), read at most every 30 s (`compose/bot-live.ts:16-22`); the games module adds each row's cover, the HOT mark with its rise, and drops ignored or merged games (`compose/hot-game.ts:131-150`; #1265, #1299). Names: the internal read is counts only until the bot names players (#122's link 2b; `presence_paths.py:6`, `contracts/screen.md:102`), and the bot has no route for the public `GET /api/bot/presence/playing` the contract names (`contracts/bot.md:223-229`), which the games hub page also calls (`modules/games/src/person.ts:132`, #1297) | half | Names "where the bot gives them": the bot gives none yet ([U4](step-12-feeds-lan-display/questions.md#u4-whose-names-may-a-screen-show), [D16](step-12-feeds-lan-display/questions.md#d16-who-builds-the-bots-names-read)) |
| Statistics history | bot, step 6 (#917) | In the bot: minute, hour and activity tables (`modules/bot/migrations/005_counts.sql`); `GET /api/bot/stats` and `GET /internal/bot/stats/games` (`contracts/bot.md:207-210, 236`). `top_games` live by player-hours over the event's window (96 h by default, settable and resettable), with moves since each game's last place (`compose/top-games.ts:41-63`; #917, #1108). `activity_graph` with `online`, `in_voice`, `messages` and `games`, over 24 h, the whole event or 1–168 h, as bars, area or hour by day (`compose/activity.ts:14-54`; #987). Milestones on online and hours played (`compose/milestones.ts:17-18`, #933) | half | `top_games` carries no cover: `stage.ts:106` looks for one the view never sets ([L8](step-12-feeds-lan-display/questions.md#l8-game-art-on-the-cards)); the import is dropped (0033, [D7](step-12-feeds-lan-display/questions.md#d7-the-legacy-history-import-389)) |
| Tournament (`tournament.*`) | tournament, step 7 | Every event rebuilds the zones (`push/hub-events.ts:39`); each build reads `GET /internal/tournament/screen` (`contracts/tournament.md:80-121`, `modules/tournament/src/screen-feed.ts:358-375`) for `bracket`, `leaderboard`, `tournament_progress` and `finalist_cards` (`compose/tourney.ts:242-268`), the evening's stories (#950) and the tournament's own hero phases, from last call to the champion, owning the screen in its window (`contracts/screen.md:298-317`; #948, #1089, #1090, #1184) | half | The hero countdown's `game` and `teams_left` are never set (`compose/widgets.ts:196-212`); `checkin_qr` is arrival only (`compose/content.ts:211`); no pin to one tournament ([D9](step-12-feeds-lan-display/questions.md#d9-several-tournaments-at-once-which-one-does-a-box-show)); progress only for brackets ([D10](step-12-feeds-lan-display/questions.md#d10-tournament-progress-and-teams-left)) |
| Surges and covers (`games.*`) | games, step 8 (#1292, #1294) | `hot_game` from `GET /internal/games/surges/live` with its follow QR (`compose/games-read.ts:49`, `compose/hot-game.ts:118`; #1265); Moments' hot game rule on `games.surge.*` (`modules/moments/src/rules.ts:146`); the catalogue's covers blurred once by Screen (`modules/screen/src/stage/art.ts:86-91`), generated art where a game has none (`modules/screen/player/src/game-art.ts`) | built | HOT on `top_games` rows and in the LAN board's header ([D15](step-12-feeds-lan-display/questions.md#d15-the-chips-computed-where)) |
| Finals (`finals.*`) | step 9, Finals | No `finals.*` events (`contracts/finals.md` is a provisional stub); the tournament's finals already reach the screens (`finalist_cards`, the race and champion phases, from #948; Moments' `finals_result`, `contracts/moments.md:103`) | left | The season cards ([D12](step-12-feeds-lan-display/questions.md#d12-the-finals-cards-which-step-builds-them)) |
| Agenda, Notify, photos, ticker | step 3 | Live | built | Nothing |

Across the feeds, these are **left**, with nothing on main:
- **The LAN board:** the six built-in layouts are Pulse, Dashboard, Hero, Split, Ambient and Portrait (`modules/screen/src/compose/layouts.ts:114`); no night scene preset among Moments' five (`modules/moments/src/scenes.ts:83`), though a scene can already switch a zone's layout at an hour (`contracts/moments.md:111-112`).
- **Live data:** Studio's tabs have no feed page (`modules/screen/src/studio/page.ts:58-69`); the zone editor's pool rows say "Nothing now" with one fixed reason per widget (`studio/pool-messages.ts:46-69`, #936).
- **VOICE and SPIKE chips** and their thresholds: only seeded sound cues (`modules/moments/src/cues/catalog.ts:178-179`); Screen's settings have none (`contracts/screen.md:528`).
- **Honest freshness:** `stale_after_seconds` is always null for the bot's widgets (`compose/region.ts:122`) and no "as of" reaches a view-model; a late bot's boxes go empty after 3–5 minutes (`compose/stats.ts:193-200`, `compose/bot-live.ts:22`) and a box of only statistics hands its space over (`compose/waiting.ts`, #1170, #1178).
- **"Preview with sample data"** and a box's settings for rows, chip, names and QR: Studio has the graph's settings only (`studio/graph-settings.ts`, #987).
- **A demo feed:** only games has a recorded one (`events/demo/games-feed.json`, #1294); the screenshots of live boxes hand in their view-models (`modules/screen/test/stack/box-fill-shots.mjs`).
- **Each consumer's lag in `/health`:** Screen's checks are Valkey, Postgres, files and render (`modules/screen/src/app.ts:167-207`).

### The step's honest size
Smaller than the pack first said: **S–M**, not M–L. Direction A, "plug in the feeds", is in effect built. What is left is the part that makes C, the living venue: the LAN board as a layout (and, if wanted, its night scene), Live data, the VOICE and SPIKE chips, honest freshness and outage-proof counts, a demo feed of bot and tournament events, and closing the half-built fields above (now playing's names, hours played, `top_games`' cover, the countdown's game and `teams_left`, a session's check-in, progress for heats, a tournament pin). The legacy LAN display's polls are dropped ([0005](../decisions/0005-signup-site-stays-outside.md)), its announce and finals views became Moments takeovers in step 4 and the tournament's phases in step 7, and its embedding protocol is gone (0010).

## How comparable products solve it
| Field | What they do | What we take |
|---|---|---|
| **Esports broadcast graphics** (standings, bracket, lower thirds from a data feed) | One data feed drives many graphics; an operator chooses what airs; corrections update quietly | One feed, many boxes; Moments decides what airs; a correction slides rows without a new moment (E7) |
| **Stadium boards and ribbon displays** | A steady scoreboard plus short celebrations on a milestone or a goal; never two celebrations at once | The steady boxes and Moments' one spotlight; milestones by energy level (L7) |
| **Airport and station status boards** | Honest freshness: a time "as of", a status word, never a blank board | "As of" when a feed is late, hide after a while, never a technical message (E1, [mockup 11](step-12-feeds-lan-display/11-edge-states.svg)) |
| **Digital signage data apps** (dashboards as widgets, data-source health) | A widget per source, a source-health page for the operator, sample data while setting up | Live data in Screen studio (U5, [mockup 09](step-12-feeds-lan-display/09-live-data.svg)), "Preview with sample data" (O3) |
| **Stream overlays and alert services** | Events trigger short alerts through a queue with a cool-down; thresholds per channel | Chips and milestones with thresholds per event and a hold time (O7, L6) |
| **Discord activity dashboards and game launchers** ("friends playing") | What is played now, by game, with art; who only for friends | Now playing by game with covers; names only where a zone opts in (U4); folding small counts (E4) |

The lesson across them: **one feed, many surfaces**, a **steady base with rare peaks**, and **honest freshness**. The legacy LAN display had the first and the peaks, but polled every 30 s, hid its staleness, and lived outside the screen's own rendering.

## Three directions
The same moment in each: Saturday 19:52, heat 2 of the Demo Cup is about to start and one game is surging.

![Three directions side by side](step-12-feeds-lan-display/01-directions.svg)

### A · Plug in the feeds
Connect each existing widget to its source and stop there.
- **Attendees:** the boxes they know fill with live numbers: Right now, now playing, standings, food.
- **Organisers:** nothing to set up; an empty box just stays empty, and nobody says why.
- **Venue staff:** nothing changes.
- **Trade-offs:** the cheapest. It leaves out the legacy LAN display's best views (top games, voice rooms, the trends, the alive chips), the design catalogue's new widgets, and any answer to "why is that box empty?". The roadmap's "LAN display page" is not delivered.
- **Cost: S–M.**

### B · The arena board
Rebuild the legacy LAN display as its own broadcast-style page beside Pulse: dense standings, top games, voice, a live lower third.
- **Attendees:** a familiar, information-dense board.
- **Organisers:** a second product to set up: its own views, settings and look.
- **Venue staff:** a link to open on any TV.
- **Trade-offs:** closest to the legacy, and fast to recognise. But it is a second renderer outside layouts and themes, which the accepted design and 0010 (no embedded pages) rule out; every theme and every screenshot doubles; and a public link raises an access question the venue screens solved with pairing.
- **Cost: L.**

### C · The living venue
Every box live within a second from its own feed, the design's new data widgets, honest states, and the LAN display reborn as a built-in layout. Nothing outside the one renderer. *Plan:* without the LAN board; the living layout takes its place ([Plan](#plan)).
- **Attendees:** Pulse and the Dashboard come alive (Right now with arrows and peaks, now playing with HOT, standings that slide, food); the new widgets: top games with art, voice rooms, the day's graph, tournament progress; chips and milestones that follow the energy level; the LAN board on the café TV and, by a night scene, on the Main screen.
- **Organisers:** Live data says what each feed is doing and why any box is empty; each data box has its settings with sample data before the bot runs; the LAN board is one tile in the layout gallery.
- **Venue staff:** the LAN board on the lobby or café TV, paired like any screen.
- **Trade-offs:** more widgets and one new history read than A; two module reads and a handful of additive contract fields. Still one renderer, one look, one rule set; the finals cards wait for their emitter.
- **Cost: M–L.**

## Recommended direction: the living venue
**C.** The screen is the heart of the platform (0022) and step 12 is the step where it gets its blood: A would wire the veins and leave the heart still, B would build a second heart beside the first. C costs less than it looks because the hard parts exist: Screen already computes arrows and peaks from counts, Moments already owns match called, standings, hot game, champion and record crowd, step 5 feeds the food box, and steps 6 and 7 emit the events. Step 12 adds the consumers, the history read, a few widgets, one layout and one organiser page, and the venue lights up.

And it delivers the roadmap's "LAN display page" the way the platform works now: the legacy page's views were widgets in disguise, its chips were the best idea in it, and its embedding was the worst. The LAN board keeps the first two and drops the third.

**Design principles**
1. **One feed, one truth, many surfaces.** Every number comes from its owner's event or module read; the hub and the screens read the same answer; nothing polls a page.
2. **Live within a second, calm on the eye.** Pushed at once, rolled, never jumped; at most one change a second per zone; the hero's pace never changes (amendment 1).
3. **Honest freshness.** "As of" when late, hidden when gone, "Collecting…" when young; never a zero that is really an outage (E1, E14).
4. **The hall reads, the crew knows.** Screens carry nothing crew-only; Live data tells the crew what each feed does and why a box is empty (U1, U5).
5. **Counts by default, names by choice.** Presence stays counts on the bus; names only where a zone opts in, never who is in a voice room, small counts folded (U4, E4).
6. **Steady base, rare peaks.** Boxes show the state; Moments owns every celebration and every sound, within one budget (L7, L12, D14).
7. **One renderer.** The LAN board is a layout, the finals cards are widgets, sample data is the same template with a mark: nothing is drawn outside layouts and themes (U2, L1).

## Key flows
Each flow names its users and its mockup. The mockups use the demo event's names only (Demo Event, Main hall, Café, Demo Cup, Demo Racer, Block Builders, Space Duel, Pixel Arena, Tower Siege, Demo Player, Player Two …).

### The feed map (the session, the planner)
Which module feeds which box, solid for events and dashed for module reads, coloured by who builds each part ([P5](step-12-feeds-lan-display/questions.md#p5-building-before-every-source-exists), [O6](step-12-feeds-lan-display/questions.md#o6-order-against-the-other-steps-and-tracks)).

![The feed map](step-12-feeds-lan-display/02-feed-map.svg)

*On main:* redrawn for this refresh: every source is built except Finals, and the widgets are sorted into live, half built and left.

### The Main screen with live data (attendees in the hall)
Pulse at 19:52: the hero with the session's game, Right now, now playing with HOT, food; the six-box Dashboard steady and during a hot-game showcase ([L9](step-12-feeds-lan-display/questions.md#l9-the-tournament-on-pulse), [U4](step-12-feeds-lan-display/questions.md#u4-whose-names-may-a-screen-show)).

![The Main screen with live data](step-12-feeds-lan-display/03-main-screen-live.svg)

*On main:* Pulse and the Dashboard are live: Right now with arrows and peaks, Playing now with covers and HOT, food, the hot game with its follow QR (#1265), top games and the graph, placed by the Director's pool (#936). Not on main: Playing now's names (the bot gives none), and Right now left the hero (#1112).

### A Saturday on the Main screen (attendees, organiser)
Doors, dinner, a heat called and the night: what the feeds change hour by hour with no hand scheduling ([U3](step-12-feeds-lan-display/questions.md#u3-what-do-the-screens-show-when-nothing-is-scheduled-and-at-night)).

![A Saturday on the Main screen](step-12-feeds-lan-display/04-a-saturday.svg)

*On main:* the day's phases, the evening's stories (#950) and the tournament's window (#1089) change the screen with no hand scheduling; the night switch to a LAN board is not built (no LAN board, no night scene preset, [U3](step-12-feeds-lan-display/questions.md#u3-what-do-the-screens-show-when-nothing-is-scheduled-and-at-night)).

*Plan (2026-12-22):* **replaced, not redrawn.** No night switch and no LAN board: the living layout's quiet shape is the night ([The living layout](#the-living-layout)).

### The LAN board (attendees, venue staff)
The legacy LAN display reborn as a built-in layout, landscape and portrait, with the alive chips in its header ([U2](step-12-feeds-lan-display/questions.md#u2-what-is-the-lan-display-page-now), [L1](step-12-feeds-lan-display/questions.md#l1-the-lan-boards-look), [L2](step-12-feeds-lan-display/questions.md#l2-how-many-boxes-on-the-lan-board)).

![The LAN board](step-12-feeds-lan-display/05-lan-board.svg)

*On main:* not built. Its boxes exist as widgets (`stats`, `now_playing`, `top_games`, `voice_rooms`, `activity_graph`, `food_status`); the header chips are food and quiet hours only (#1088).

*Plan (2026-12-22):* **replaced, not redrawn.** There is no LAN board: "LAN display is whatever is displayed on the screen". Its six boxes are the living layout's six-box shape, and its chips are package 5's marks, on their boxes ([The living layout](#the-living-layout)).

### The data widgets (attendees; the organiser picks them)
Top games now and tonight, collecting, the graph's games metric and whole-event window, voice rooms, now playing with names, tournament progress, a new peak, the day in numbers, stale, and standings before the first result ([L3](step-12-feeds-lan-display/questions.md#l3-top-games-which-windows), [L4](step-12-feeds-lan-display/questions.md#l4-the-activity-graph-which-metrics-and-windows), [D5](step-12-feeds-lan-display/questions.md#d5-the-history-read-which-shape)).

![The data widgets](step-12-feeds-lan-display/06-data-widgets.svg)

*On main:* top games by player-hours over the event's window with moves (#917, #1108), the graph's games metric, whole event and hour by day (#987), voice rooms, tournament progress for brackets (#948) and the milestone card (#933) are built, in their own frames; for those, main's CI screenshots are the reference, not this sheet. Not on main: "Collecting…" on a screen (only in Studio's preview, `compose/activity.ts:76-80`), names on Playing now, hours played in the day's numbers, "as of".

### A tournament session on the screens (players, the hall)
Registration open, check-in (only when on), match called, a result in, the champion; the standings and heats boxes closer ([D8](step-12-feeds-lan-display/questions.md#d8-the-tournament-feed-events-only-or-a-catch-up-read), [L10](step-12-feeds-lan-display/questions.md#l10-the-tournaments-matches-a-bracket-tree-or-a-list-of-heats), [E7](step-12-feeds-lan-display/questions.md#e7-a-result-is-corrected)).

![A tournament session](step-12-feeds-lan-display/07-tournament.svg)

*On main:* the tournament owns the screen in its window with full frames from last call to the champion (#948, #1089, #1090, #1184), far past this sheet; the screenshots of `modules/screen/test/stack/` are the reference. Not on main: the session's check-in QR, the countdown's game and teams left, a "corrected" mark.

### Alive chips, milestones and the finals cards (attendees)
HOT, VOICE and SPIKE on their boxes; a new peak at calm, lively and party; the finals cards drawn for the Finals track ([L6](step-12-feeds-lan-display/questions.md#l6-the-legacy-alive-chrome-chips-pulse-strip-cover-wash), [L7](step-12-feeds-lan-display/questions.md#l7-milestones-at-each-energy-level), [U8](step-12-feeds-lan-display/questions.md#u8-milestones-which-and-who-sets-them), [D12](step-12-feeds-lan-display/questions.md#d12-the-finals-cards-which-step-builds-them)).

![Alive chips, milestones and the finals cards](step-12-feeds-lan-display/08-alive-milestones-finals.svg)

*On main:* HOT is built as Playing now's row mark and the hot game (#1265); milestones on online and hours played, full screen first and then a card that follows the energy level (#933, #1184, #1249). Not on main: VOICE and SPIKE, milestones on voice or one game, the season cards (step 9).

### Live data (organiser, crew)
Screen studio's new page: a card per feed in the shared card grid, the boxes showing nothing and why, and recent changes; the same on a phone ([U5](step-12-feeds-lan-display/questions.md#u5-what-does-the-organiser-get-for-the-feeds), [O4](step-12-feeds-lan-display/questions.md#o4-watching-the-feeds)).

![Live data](step-12-feeds-lan-display/09-live-data.svg)

*On main:* not built; the zone editor's pool says "Nothing now" with one reason per widget (#936).

### A data box's settings and the layout gallery (organiser)
The zone editor with the Top games box picked: window, rows, the minimum count, the chip, names, the QR, and a preview with sample data; the LAN board in the layout gallery on a phone ([O3](step-12-feeds-lan-display/questions.md#o3-data-for-demos-ci-and-setup), [O7](step-12-feeds-lan-display/questions.md#o7-where-do-the-thresholds-live), [E4](step-12-feeds-lan-display/questions.md#e4-privacy-at-a-small-event)).

![A data box's settings](step-12-feeds-lan-display/10-box-settings-and-layouts.svg)

*On main:* the box's widget list, dwell and the graph's settings are built (#936, #987); rows, minimum, chip, names, QR and "Preview with sample data" are not.

### Edge and failure states (attendees; the crew reads why)
Slow and gone feeds, no Discord server, an opt-out, a game with one player, a correction, a cancelled heat, an offline screen and a Discord outage ([E1](step-12-feeds-lan-display/questions.md#e1-the-bot-is-slow-or-gone)–[E14](step-12-feeds-lan-display/questions.md#e14-a-discord-outage-looks-like-an-empty-hall)).

![Edge and failure states](step-12-feeds-lan-display/11-edge-states.svg)

*On main:* panels 4 and 5 redrawn for 0034 (everyone counts, no minimum). No server bound (3) is built for Playing now and voice; a heat cancelled (7) drops out of the screens with no strike-through; slow, gone and outage (1, 2, 9) show no "as of": the boxes empty and hand over their space; a correction (6) has no mark.

### Every mockup
| File | What it shows | For whom | Against main |
|---|---|---|---|
| [01-directions.svg](step-12-feeds-lan-display/01-directions.svg) | The three directions side by side | the session | kept: A is in effect built; B and C stay the choice |
| [02-feed-map.svg](step-12-feeds-lan-display/02-feed-map.svg) | Sources, events and reads, widgets, and what main has | the session, the planner | **redrawn**: build state at 105e2eb3 |
| [03-main-screen-live.svg](step-12-feeds-lan-display/03-main-screen-live.svg) | Pulse with live data; the Dashboard steady and during a showcase | attendees in the hall | kept: boxes live, names not |
| [04-a-saturday.svg](step-12-feeds-lan-display/04-a-saturday.svg) | Four moments of a Saturday on the Main screen | attendees, organiser | **replaced** by the plan's frames (2026-12-22), not redrawn |
| [05-lan-board.svg](step-12-feeds-lan-display/05-lan-board.svg) | The LAN board, landscape and portrait | attendees, venue staff | **replaced** by the plan's frames (2026-12-22), not redrawn |
| [06-data-widgets.svg](step-12-feeds-lan-display/06-data-widgets.svg) | Twelve data widgets and states in a Dashboard box | attendees, organiser | kept: most widgets built in their own frames |
| [07-tournament.svg](step-12-feeds-lan-display/07-tournament.svg) | A session from registration to the champion; standings and heats closer | players, the hall | kept: main's tournament frames go further |
| [08-alive-milestones-finals.svg](step-12-feeds-lan-display/08-alive-milestones-finals.svg) | Chips, a milestone at three energy levels, the finals cards | attendees | kept: HOT and milestones built; VOICE, SPIKE, cards not |
| [09-live-data.svg](step-12-feeds-lan-display/09-live-data.svg) | Screen studio → Live data at 1280 px and 390 px | organiser, crew | kept: not built |
| [10-box-settings-and-layouts.svg](step-12-feeds-lan-display/10-box-settings-and-layouts.svg) | A data box's settings with sample data; the layout gallery on a phone | organiser | kept: partly built |
| [11-edge-states.svg](step-12-feeds-lan-display/11-edge-states.svg) | Nine edge and failure states | attendees, crew | **panels 4 and 5 redrawn** (0034) |
| [plan-v-big.jpg](step-12-feeds-lan-display/plan-v-big.jpg), [plan-v-busy.jpg](step-12-feeds-lan-display/plan-v-busy.jpg), [plan-v-six.jpg](step-12-feeds-lan-display/plan-v-six.jpg), [plan-v-quiet.jpg](step-12-feeds-lan-display/plan-v-quiet.jpg), [plan-v-side.jpg](step-12-feeds-lan-display/plan-v-side.jpg) | The plan's frames: the living layout's five shapes, made with the real player | attendees, the product owner | new for the plan (2026-12-22) |

## Port, drop or invent
Each with its reason ([0020](../decisions/0020-best-of-old-freely-new.md)).

### Port as is (pure code and its tests, with clock and settings injected)
- **The alive thresholds** (`lan-display-alive`): HOT 4, busy voice 5, spike 5 and their parsing as the defaults of the event's settings (O7). Proven at real events.
- **The trend window and arrow helpers** (`trend-window`, `trend-arrow`): only where they match Screen's built arrow rule; Screen's rule wins where they differ.
- **The finals card phases and hold windows** (`lan-display-finals-card`): the spec for the Finals track's cards (D12).

### Port with changes
- **The stats view** (D2) becomes the LAN board's six boxes (U2), each a widget of its own.
- **The stats fold** (D9) becomes the bot's hourly aggregates and the two history reads (D4, D5): SQL over samples, not a JSON blob refreshed by a request.
- **Top games 96 h** becomes `top_games` with a window, 96 h one of four (L3).
- **The chips** (D3) move onto the boxes they describe and into the LAN board's header; HOT follows Games' surge (L6, D15).
- **The demo overlays** (D6) become the demo feed for CI and "Preview with sample data" (O3).
- **The tournament screen payload** (T10) becomes the tournament consumer with a catch-up read (D8) and the heats list (L10).
- **The cover chain** (T12) is the games module's covers; Screen only blurs and caches (D11).
- **The stale rule** (`snapshot-freshness`, voice only in the legacy) becomes one rule for every live widget (E1).

### Drop
- **The page and its iframe protocol** (D1, D5): a layout and Moments replace them (0010).
- **Polls and the polls RSS** (D7, D13): dropped with the legacy site's polls (0005).
- **The browser's trend memory** (D12, a public write): arrows are computed on the server.
- **The pulse strip and the cover wash** (D3): the countdown's chip, Moments and the stage's art layer do their jobs (L6).
- **URL parameters as configuration**: settings per event (O7).
- **The 15-minute snapshot retention and the singleton blob** (D9, D10): D1 workarounds.

### Invent
*Plan (2026-12-22):* the LAN board and the night scene preset below are replaced by the living layout.

- **The LAN board:** a built-in layout and its portrait twin (U2, L2).
- **Live data:** feed health in words for the crew (U5).
- **Honest freshness for every live widget,** and outage-proof counts (E1, E14).
- **`top_games`, `voice_rooms`' view-model, `tournament_progress`,** and the graph's games metric and whole-event window (L3, L4, D10).
- **Milestones on more counts** (in voice, hours played, one game's players) for Moments' trigger (U8).
- **Folding small counts** on screens (E4).
- **A night scene preset** that switches chosen zones to the LAN board (U3).

## Proposed issue changes
*Plan (2026-12-22):* superseded by [the plan's packages](#the-packages); kept as the pack proposed them.

The step's existing issue (#389) is input, not a fixed scope. The lead applies these after the session; the pack's author creates and edits no issues. Every contract item below is additive and ships with the code that uses it ([0029](../decisions/0029-additive-contracts-ship-with-consumers.md)); none is breaking. Risk follows [P4](step-12-feeds-lan-display/questions.md#p4-risk-classes).

### What main overtook
*Refresh (#1308).* The proposals below are kept as written for the session. Against main at 105e2eb3:
- **The tournament on the screens:** built by #948 and its follow-ups, with the catch-up read (`GET /internal/tournament/screen`, not the proposed `/now`), `tournament_progress` for brackets and the hub's view. Left: the countdown's game and `teams_left`, a session's `checkin_qr`, a pin (D9), progress for heats (D10), a "corrected" mark (E7).
- **The bot's counts, voice rooms and now playing:** counts, `voice_rooms` (as its own `bot.voice.counted`, not a field on `bot.presence.counted`) and `now_playing` are built (#857, #1030); HOT from surges is built (#1265). Left: names (D16), outage-proof counts (E14), VOICE and SPIKE with their thresholds. Folding small counts is dropped by 0034 (E4), and so is the high risk class the names gave this issue (P4).
- **#389, the statistics history:** closed. The history and `top_games` were built by #917, the graph's metrics and windows by #987, without an import (0033). Left: `today_numbers`' hours played and `top_games`' cover.
- **The LAN board, Live data and milestones:** milestones on online and hours played are built in Screen (#933, #1184); the LAN board, the night scene, Live data, sample data, the demo feed, `/health` lag and the spotlight's new types are not.
- **Out of step 12:** the hour-by-day graph proposed out is built (#987).

### Add · the plan issue
`docs(briefs): step 12 (feeds and LAN display): plan`, blocked by #168; the build issues below are blocked by it ([P8](step-12-feeds-lan-display/questions.md#p8-the-plan-issue)).

### New · the tournament on the screens (normal)
Proposed title: `feat(screen): the tournament on the screens`.
- [ ] Screen consumes `tournament.*` into `bracket` (a session's heats, L10), `leaderboard` (rank moves, finalists, corrections quietly, E7), the hero's game, cover and `teams_left`, and `checkin_qr` with the session's purpose; a catch-up read for restarts and new zones (D8, additive in the tournament contract); several tournaments with an optional pin (D9)
- [ ] `tournament_progress` (D10, additive on the Session if step 7's plan agrees)
- [ ] Stack test with the demo feed: a session's events reach a zone's boxes by push; CI screenshots next to [mockup 07](step-12-feeds-lan-display/07-tournament.svg)

Out of scope: Moments' tournament moments (built in step 4); elimination brackets (Finals track).

### New · the bot's counts, voice rooms and now playing on the screens (high: presence names)
Proposed title: `feat(screen,bot): now playing, voice rooms and trusted counts on the screens`.
- [ ] The bot's module path for who plays what (D2) and Screen's `now_playing` consumer; names only with the zone's opt-in, never to a guest (U4)
- [ ] `voice_rooms` with an additive `voice_rooms` on `bot.presence.counted`: public rooms, counts only (D3)
- [ ] Counts not trusted while the client is not ready: no zero, no SPIKE, no new peak (E14); small counts folded on screens (E4)
- [ ] HOT from Games' surges when the module is on (D15); VOICE and SPIKE chips with the event's thresholds (O7, L6)
- [ ] Tests: opted-out members are never named or counted; a guest never gets names; CI screenshots next to [mockups 03 and 08](step-12-feeds-lan-display/03-main-screen-live.svg)

Out of scope: the history (below); names of play-time leaders (U4).

### #389 · the statistics history: keep, rewrite (high: personal data)
Proposed title: `feat(bot,screen): the statistics history and its widgets`.
- [ ] The bot's two history reads, counts and hours only (D4, D5, additive in the bot contract), from #122's samples, with the retention of 0027
- [ ] Screen's `top_games` with its windows (L3, D6), the graph's games metric and whole-event window (L4), `today_numbers`' hours played; "Collecting…" under 3 hours (E3)
- [ ] The legacy import goes into #125's migration (D7 A), or stays here if the session picks D7 B
- [ ] CI screenshots next to [mockup 06](step-12-feeds-lan-display/06-data-widgets.svg)

Out of scope: records across a series (U10); the event report (N7).

### New · the LAN board, Live data and milestones (normal)
Proposed title: `feat(screen,moments): the LAN board, Live data and milestones`.
- [ ] The LAN board and its portrait twin as built-in layouts; a night scene preset, off by default (U2, U3, L1, L2; [mockup 05](step-12-feeds-lan-display/05-lan-board.svg))
- [ ] Screen studio → Live data (U5; [mockup 09](step-12-feeds-lan-display/09-live-data.svg)); each consumer's lag in `/health` (O4)
- [ ] The data boxes' settings and "Preview with sample data"; the demo feed for the stack and CI (O3; [mockup 10](step-12-feeds-lan-display/10-box-settings-and-layouts.svg))
- [ ] Moments' `milestone` trigger gains in voice, hours played and one game's players (U8, D14, additive); milestones by energy level (L7); `top_games` and `today_numbers` in the crew spotlight (U9); the new counts-only types in `GET /api/screen/now` (U7)
- [ ] The step's exit check (below), run on the demo stack

Out of scope: a public live link (P7); the finals cards (D12).

### Out of step 12 (proposed)
The food box (step 5's plan, P6); the finals cards (the Finals track, D12, a `Roadmap note:`); a public live link or stream overlay (P7); play-time leaders by name (U4); records across a series (U10); hour-by-day graphs (L4).

### Order (a sketch for the planner)
1. **The tournament on the screens** and **the bot's counts and now playing**: in parallel, after steps 6 and 7 merge; the second is high and gets its own package.
2. **#389, the history:** after #122 (step 6); high, its own package, parallel with the first two.
3. **The LAN board, Live data and milestones** last, as the roadmap says: it places the widgets the others build. If the session picks D7 A, #389 is smaller and may join the bot's package as one high-risk package (one accept).

## Proposed exit criteria
*Plan (2026-12-22):* superseded by the plan's "Done means" ([The packages](#the-packages)).

The roadmap's "live data on the Main screen", made checkable ([P3](step-12-feeds-lan-display/questions.md#p3-the-exit-criterion)):
- On the demo stack with the demo feed, each live box of the Main screen (Right now, now playing, standings, the hero's game, food, top games, voice rooms) updates by push within about a second of its event; a stack test asserts it and CI screenshots show it.
- The LAN board plays on a second zone, landscape and portrait, with CI screenshots next to mockup 05.
- Live data shows every feed's state, and a box without a feed is explained there.
- A stale feed dims with "as of" and a Discord outage shows no zero and fires no SPIKE (tests).
- On the test server with the real bot, Right now and now playing follow real counts.

## Open questions
*Plan (2026-12-22):* none left; every question is answered ([the bank](step-12-feeds-lan-display/questions.md#answered-2026-12-22)).

All of them are in the [question bank](step-12-feeds-lan-display/questions.md): 68 in six themes, each with options and a recommendation. Refreshed against main ([the bank's summary](step-12-feeds-lan-display/questions.md#refreshed-against-main)): 29 answered, 15 answered in part, 23 still open, and one new (D16). **Decide first:** P1 (the direction), U2 (what "the LAN display" is now), U4's open part and D16 (names on the screen, and who builds the bot's names read), D12 (the finals cards), P2 (the issue set), P3 (the exit criterion).
