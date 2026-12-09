# Games track brief (research pack)

The research pack for the product owner's brainstorming session on the [Games track](../roadmap.md#games) (epic #66), issue #173. It follows the [outline of a research pack](README.md#outline-of-a-research-pack) and its mockup rules, and the product owner's way forward of 2026-12-09 for this track: a **small pack** that starts from what is built and covers only what is left (matching, surges, favourites and their notification), says for each part whether it needs a `games` module at all, keeps LFG, each game's competition rules and any legacy data out, and asks its questions in the new format (every question with a recommendation; a "Decide in the session" list of at most 25; the rest accepted as recommended unless the product owner objects), with a decision trace from every question to a proposed issue. After this merges, the lead runs the session, writes the final plan into this brief (`## Plan`) and writes the track's issues; the product owner accepts the plan before any build starts.

**In this pack**
- This file: the product owner's decisions, what to decide in the session, the goal, what was read, what is built, where each part lives, how others solve it, the legacy in one paragraph, three directions and the recommended one, the flows, every mockup, port / drop / invent, what the contracts need, proposed issues with the decision trace, exit criteria and roadmap notes.
- [track-games/questions.md](track-games/questions.md): the question bank, 46 questions in six themes (U, L, D, E, O, P), each with options, a recommendation, a status (**Needs you** or **Recommended**) and its issue.
- [track-games/](track-games/): 11 sheets, listed under [Every mockup](#every-mockup).

## The product owner's decisions
Settled before this pack; no question reopens them.

**The games catalogue, 2026-11-28** (on #173). The legacy bot had no catalogue: every 30 s it took each member's "playing" activity as a game, kept the application id most players carried, took cover art from Discord's activity image or else from Steam by name, and ranked the top 10 by player-time. The list grew by itself, and that is kept:
1. **The catalogue grows from Discord by itself.** Every detected "playing" activity enters the event's catalogue; its key is the Discord application id, or the cleaned name when there is none. Cover art: Discord's activity image first, then Steam.
2. **Games Discord recognises are shown at once,** under Discord's official name for the id (its detectable-applications list), never the text a player typed.
3. **Name-only activities are shown from 2 players:** counted from the start, but in lists, boards and stats only once 2 different people at the event have played it. Moderators can hide or merge any game; a hidden game never comes back by its activity.
4. **Sorted by popularity:** player-time at this event (the bot's per-minute counts), then follower count; before an event has data, the previous event of the series (counts only).
5. **Featured games:** organisers tick a list in their own order; those come first wherever people pick from the catalogue (following, the hub, later tournaments); the rest follow by popularity.

contracts/games.md changes to match, additive where it can be.

**The way forward, 2026-12-09** (on #173). Games is in version 1 with a small pack. Start from what is built: the bot's activity tracker and player-hours ([contracts/bot.md](../../contracts/bot.md#counts): player-hours, peaks, the statistics' reset), the screen's top-games widgets, Tournament's game catalogue client and art (`modules/tournament/src/games.ts`, `game-art.ts`), and [contracts/games.md](../../contracts/games.md). Out: LFG and each game's competition rules ([0031](../decisions/0031-mini-tournaments-after-v1-day-schedules.md)), and any legacy data (the platform starts from scratch, #1071). Sheets at 1280 and 390 px; screen sheets at 1920, one at 2560.

## Decide in the session
Ten questions, ordered by what blocks the plan first. Every other question is **accepted as recommended unless you object.**
1. [D1](track-games/questions.md#d1--a-games-module-or-the-bot) · A small `games` module, or the catalogue inside the bot. Recommended: the module (it is small, and every consumer already expects it).
2. [D2](track-games/questions.md#d2--the-contract-change) · Remove the baseline list and members' additions from the contract (a breaking change, its own PR first, your accept), or keep them unused. Recommended: remove.
3. [U1](track-games/questions.md#u1--where-games-lives-in-the-hub) · A Games tab in the hub, or only switches on the Alerts page. Recommended: the tab (direction B); the cost is that on a phone Play and Alerts go under "2 more".
4. [U4](track-games/questions.md#u4--when-a-game-gets-hot) · A surge on a level only, or a level that is rising. Recommended: rising, +2 in 10 minutes.
5. [D5](track-games/questions.md#d5--two-different-people) · How "2 different people" is counted when the bus carries counts only. Recommended: the bot counts different members per typed name.
6. [E1](track-games/questions.md#e1--a-typed-name-on-the-hall-screens) · A typed-name game on the hall screens straight from 2 players, or after an organiser has seen it, with a word filter. Recommended: after an organiser has seen it.
7. [L3](track-games/questions.md#l3--which-art-goes-where) · One cover everywhere, or the square image in lists and a wide picture in heroes. Recommended: two shapes.
8. [L1](track-games/questions.md#l1--a-qr-on-the-halls-hot-game) · A "Follow it" QR on the hall's hot game. Recommended: yes, in the hero only.
9. [P1](track-games/questions.md#p1--the-issue-set) · The issue set and its three packages. Recommended: as proposed.
10. [P2](track-games/questions.md#p2--the-exit-criterion) · The exit criterion. Recommended: the roadmap's, plus a follower's push and a featured game leading the lists.

**Accepted as recommended unless you object:** U2, U3, U5, U6, U7, U8, U9, U10 · L2, L4, L5, L6, L7 · D3, D4, D6, D7, D8, D9, D10, D11 · E2, E3, E4, E5, E6, E7, E8, E9 · O1, O2, O3, O4, O5, O6 · P3.

## Goal
The games people play at an event ([roadmap](../roadmap.md#games)): what is being played now, what is hot, and which games a person cares about, with a push when one of them gets hot. The catalogue fills itself from Discord; organisers only feature games and fix the rare wrong entry. Competitions are Tournament's ([0030](../decisions/0030-finals-integrated-one-tourney-core.md)); LFG and each game's competition rules come later ([0031](../decisions/0031-mini-tournaments-after-v1-day-schedules.md)).

## What was read
- **Decisions:** [0022](../decisions/0022-product-vision.md) (the product vision: LFG and game-aware voice lobbies later; no venue edge box), [0013](../decisions/0013-multi-tenant-core.md) (one event, one tenant), [0020](../decisions/0020-best-of-old-freely-new.md), [0025](../decisions/0025-finals-and-games-modules.md) (the generic `games` module), [0029](../decisions/0029-additive-contracts-ship-with-consumers.md), [0030](../decisions/0030-finals-integrated-one-tourney-core.md), [0031](../decisions/0031-mini-tournaments-after-v1-day-schedules.md) (competition rules wait), [0032](../decisions/0032-hub-equal-on-pc-and-phone.md) (the hub equal on PC and phone), and #1071 (nothing migrated; its ADR 0033 is not merged yet).
- **The roadmap's** Games track text, and the Parallel tracks' rules.
- **Contracts:** [games.md](../../contracts/games.md) and its OpenAPI file; [bot.md](../../contracts/bot.md) (Counts, Who plays what, For the screens, Clone); [notify.md](../../contracts/notify.md) (the `game` topic, follows, expiry, the hub); [screen.md](../../contracts/screen.md) (`hot_game`, `now_playing`, `top_games`, card art, the showcase and queue jumps); [moments.md](../../contracts/moments.md) (the `hot_game` rule); [tenants.md](../../contracts/tenants.md) (series and clone, info-page mode, privacy).
- **The design guideline** ([docs/design](../design/README.md)): amendments 3 (grids and the form first) and 5 (equal on PC and phone), [experience-map.md](../design/experience-map.md) (Games owns the hot game and game art), [widgets.md](../design/widgets.md) (`hot_game`, `now_playing`).
- **Built code:** `modules/tournament/src/games.ts` and `game-art.ts` (the catalogue client, the Steam chain, the art copy), the bot's counts and player-hours, Screen's and Moments' surge handling, Notify's follows and the hub's Play page, the kit's tab bar (three tabs on a phone).
- **Legacy:** [the canccubot inventory](../legacy-inventory/canccubot.md) (the game detector, the hot-game banner) and [the canccuplatform inventory](../legacy-inventory/canccuplatform.md) (X5 hot-game banner, X4 trigger settings, the game snapshots), and the legacy `game_detector.py` and `steam_cover.py` for the rules they encode.
- **The epic and its issues:** epic #66 (written for the old Games track, still listing competition rules), #132 (game topics), #148 (finals and games split), #681 (the general tourney core), and the App track's pack ([track-app.md](track-app.md), its Play sheet and the plan to show now playing by game).

## What the platform already has
Most of this track's surface is built; what is missing is the one module that turns activities into games.
- **The bot counts** every "playing" activity per minute (application id, name, players; never who), keeps player-minutes per activity per hour, serves the top games by player-hours over a window with peaks and moves, honours a statistics reset, and names a game by the catalogue's rule, with an interim rule while no catalogue exists (#916, #917, #987). It publishes `bot.activities.counted` each minute, which the contract names as the surge input.
- **Screen** draws `hot_game` (and jumps it into the hero for a minute, tinting the stage with its art), `now_playing` and `top_games`, and plans the catalogue's covers as card art.
- **Moments** has the `hot_game` rule (hero, falling back to the rail, 120 s, ended by `games.surge.ended`) and the Hot game preset.
- **Notify** has follows for any entity topic, the `game` topic's shape in its contract, quiet hours, the cap, expiry and Discord DMs; the hub frame and its Play page exist.
- **Tournament** reads `GET /api/games/catalogue` for its session's game, with its own Steam chain and art copy for games the catalogue lacks.
- **Not built:** the `games` module itself (an empty folder), so no catalogue, no surges, no `game` topic registration and no Games pages.

## Where each part lives
The product owner asked, for each part, whether it needs a `games` module at all ([sheet 11](track-games/11-how-it-works.svg); [D1](track-games/questions.md#d1--a-games-module-or-the-bot)).

| Part | Home | State |
|---|---|---|
| Counting activities, player-hours, peaks, the reset | bot | built |
| The activity's art and how many people carried a typed name | bot | additive (G3) |
| Player-time per game over the whole event, every game | bot | additive read (G3) |
| The matching rule | games sets it, bot applies it | built (the rule), changes with the catalogue |
| The catalogue: growth, Discord's names, covers, hide, merge, featured, order | games | new (G2) |
| Follower counts for the order | notify | additive read (G2) |
| Surges | games | new (G4) |
| Follows, the push, the DM | notify, bot | built; the `game` topic is registered by games (G4) |
| The hot game on the screens | screen, moments | built |
| Covers on the everyday boxes, the hot game's QR | screen | additive (G7) |
| The hub's Games pages, the organiser's Games page | games | new (G5, G6) |
| Tournament's game picker | tournament | built: no change |

So yes, the track needs a `games` module, and a small one: the catalogue and surges need a home with storage, events and pages, and every consumer already expects `games` (D1). Everything else extends what is built.

## How comparable products solve it
- **Discord itself** detects games from a list of known applications and shows them under their official names and icons in member lists and the "Active now" panel. Lesson: people accept automatic detection, and the official name is what they recognise (decision 2).
- **Steam's friends list and its player charts** show who is in-game and rank games by players now, with "trending" by rise. Lesson: rank by what is played, and call out a rise, not a level (U4).
- **Twitch's directory** sorts categories by live viewers and lets people follow a category; the follow drives notifications. Lesson: a follow is per category and cheap to give; the sort is live counts (decision 4, U1).
- **Console "friends playing" notifications** tell you when a friend starts a game, opt-in, throttled. Lesson: per-game opt-in and a cool-down, or people turn it all off (U5, U6).
- **Venue and esports screens** show "most played" and live counts as ambient content between matches. Lesson: covers and big numbers carry across a room; names do not (L3, L5).

## The legacy in one paragraph
The legacy bot's game detector counted every member's "playing" activity each 30 s (bots excluded, names sanitised and title-cased, the majority application id and https activity art kept), pushed game snapshots to the signup site's LAN display, and fired a hot-game banner on the signage when at least `GAME_THRESHOLD` (4) members played one game, for 120 s, with a per-game cool-down of 900 s; the thresholds were edited on signage's trigger page. Covers came from the activity image, else a Steam store search by name. Its stats history ranked the top 10 games by player-time over 96 h. There was no catalogue, no moderation and no follow. The platform's bot already ported the counting and the player-hours; this track ports the rules (threshold 4, cool-down 15 minutes, art order) and invents the rest. No legacy data moves (#1071).

## Directions weighed
All three share the same engine, the catalogue that grows from Discord and the surges; they differ in what people see ([sheet 01](track-games/01-directions.svg)).

### A · Counts only (the minimum)
- **Idea:** Games is an engine with no page. The catalogue grows, surges reach the screens, and follows are a list of switches on the Alerts page.
- **Attendees:** a switch per game; a push when one gets hot; nothing to browse between surges.
- **Organisers:** the settings form and a plain table to hide or merge; featured games show only in pickers.
- **Venue crew:** nothing new.
- **Cost:** the smallest: the module's engine, the bot's additions, one section on Notify's Alerts page.
- **Trade-off:** follows hide in settings, so few people find them; the hub never shows what is played, and featured games have nowhere to be first.

### B · The games wall (recommended)
- **Idea:** Games is a place in the hub: what is hot now, the featured games, everything ranked by play here, and one page per game with its live count, who plays and a follow star.
- **Attendees:** a Games tab, equal on phone and PC; one tap to follow; the push opens the game's page; the hall's hot game carries a QR to it.
- **Organisers:** one Games page: featured games by drag and drop, what is new on the list, hide and merge, and the hot-games settings with a preview of the last 24 hours.
- **Venue crew:** nothing to run: the list fills itself and the screens follow it.
- **Cost:** A plus two hub pages, the organiser page and covers on the screens; about one package more than A.
- **Trade-off:** more pages to keep equal on phone and PC; they live in the hub's frame, which exists.

### C · Game rooms (not chosen)
- **Idea:** each game is a live room: who plays, in which voice rooms, and an "I'm in for a round" button that posts to the event's Discord.
- **Attendees:** the strongest social pull.
- **Organisers:** moderate the posts and the names; pick where the rooms post.
- **Venue crew:** answer "why is my name there".
- **Cost:** the highest: B plus Discord posting, names on every view, rate limits and moderation.
- **Trade-off:** it is looking-for-group by another name, which the product owner keeps out of version 1.

## Recommended direction: the games wall
Take B. The engine is the expensive, invisible half, and A spends it without giving anyone a reason to open the hub between surges; B adds two pages and turns the same data into the hub's liveliest tab. The order the product owner decided (featured, then player-time here, then followers) is information people want to see, not just a sort key for pickers, and it only shows on a page. The follow is the track's one personal feature, and it needs a place where the star sits next to the game, not a switch list. The surge becomes a loop: the hall lights up, the QR or the push leads to the game's page, the page shows who plays, and the follow brings the next one to your phone. C is the richer idea, but it is LFG, and LFG waits.

What makes B work:
- **Nothing to curate.** The list fills itself (decisions 1–3); organisers feature a few games and hide the rare joke. The organiser page leads with "New on the list" so the one task is visible ([sheet 05](track-games/05-organiser-games.svg)).
- **A surge is a rise.** A game everyone plays all evening is not news; six people starting one game in ten minutes is ([U4](track-games/questions.md#u4--when-a-game-gets-hot)). The settings preview shows organisers how often the hall would light up before they save ([sheet 06](track-games/06-organiser-hot-games.svg)).
- **Big where it counts.** The hot game is one name and one number: on the screens and the hub's hot card they fill the space (sheets 02, 07, 08). Lists stay lists ([L2](track-games/questions.md#l2--the-hub-lists-form)).
- **The hall screen stays safe.** A typed name reaches the screens only after an organiser has seen it ([E1](track-games/questions.md#e1--a-typed-name-on-the-hall-screens)); the hub and the organiser page show it from 2 players as decided.

## Key flows

### Following a game (attendee)
Games tab → star on a game → "You follow it; we'll tell you when it gets hot; how you hear it: push" → the game gets hot → push "Block Builders is hot: 6 playing right now" → the game's page with its live count and who plays ([sheet 04](track-games/04-flow-follow-and-push.svg)). A guest sees the same list with counts and a sign-in card ([sheet 02](track-games/02-hub-games-phone.svg), C).

### A surge in the hall (attendees in the hall)
Players on one game reach the threshold while rising → `games.surge.started` → for its first minute the hot game takes the hero and its art washes the stage ([sheet 07](track-games/07-screen-surge-1920.svg), [08](track-games/08-screen-surge-2560.svg)); while a crew spotlight holds the hero it takes the rail ([sheet 09](track-games/09-screen-covers-and-rail.svg), B); the ticker says it once. Moments and Screen do this today; only the event is new.

### How an activity becomes a game (the engine)
A member plays → the bot counts the activity each minute, with its art and, for a typed name, how many different people have carried it → the games module finds the game by id or alias, or adds one: a Discord-known id is listed at once under Discord's name; a typed name is counted and listed from 2 people; a hidden game is left out and never comes back ([sheet 11](track-games/11-how-it-works.svg)).

### Featuring and fixing (organiser)
Games page → Featured: Add (searches the event's games and Discord's list), drag to order → New on the list: Show now, Merge or Hide → All games ranked by play here, with a menu per game → Settings: hot games with a preview ([sheets 05](track-games/05-organiser-games.svg), [06](track-games/06-organiser-hot-games.svg)).

### Every mockup
| File | What it shows |
|---|---|
| [01-directions.svg](track-games/01-directions.svg) | The three directions side by side, for attendees, organisers and venue crew, with cost and trade-off; B recommended |
| [02-hub-games-phone.svg](track-games/02-hub-games-phone.svg) | The hub's Games tab and one game's page at 390 px: signed in, one game, a guest |
| [03-hub-games-pc.svg](track-games/03-hub-games-pc.svg) | The same two pages at 1280 px (drawn at 70 %) |
| [04-flow-follow-and-push.svg](track-games/04-flow-follow-and-push.svg) | The follow's loop: follow, the hall's surge, the push, the game's page (390 px) |
| [05-organiser-games.svg](track-games/05-organiser-games.svg) | The organiser's Games page: featured by drag and drop, new on the list, all games; at 1280 and 390 px |
| [06-organiser-hot-games.svg](track-games/06-organiser-hot-games.svg) | Hot-games settings at their defaults with the 24-hour preview, the merge and hide dialogs; at 1280 and 390 px |
| [07-screen-surge-1920.svg](track-games/07-screen-surge-1920.svg) | A surge on the Pulse at 1920 × 1080, full size: the hot game in the hero with its QR, the stage in its art |
| [08-screen-surge-2560.svg](track-games/08-screen-surge-2560.svg) | The same at 2560 × 1440 (drawn at 75 %) |
| [09-screen-covers-and-rail.svg](track-games/09-screen-covers-and-rail.svg) | The Dashboard with the catalogue's covers; a surge in the rail while the hero is busy (1920, drawn at 48 %) |
| [10-states.svg](track-games/10-states.svg) | Edge states: before anyone plays, Games down, a merged game, a hidden game, no Discord server, the follow limit (390 px) |
| [11-how-it-works.svg](track-games/11-how-it-works.svg) | For the session: how an activity becomes a game, what reads the catalogue, and where each part lives |

The sheets were drawn by a throwaway script kept out of the repo, as in earlier packs, in the shipped look: the hub and organiser pages in the platform's tokens (`packages/ui`), the hall screens in the screen theme of earlier screen sheets. Game names, player names and covers are invented; covers are abstract art. Screens carry no question numbers, module or event names from the code, ids or typed numbers; notes sit in the captions. Rendered once in headless Chromium (the Playwright image): no text with `data-box` runs outside its box on any sheet.

## Port, drop or invent
Each with its reason ([0020](../decisions/0020-best-of-old-freely-new.md)).

### Reuse as is
- **The bot's counting and player-hours** (built on the platform from the legacy's ideas): the catalogue's input and its order.
- **Screen's `hot_game`, Moments' hot game rule, Notify's follows and delivery:** built for this track's events.
- **Tournament's art copy** (`game-art.ts`): copy once onto the event's files, re-encoded, on the quota; lifted into kit-ts for its second user ([D7](track-games/questions.md#d7--the-activitys-art)).

### Reuse with changes
- **The legacy hot-game policy** (threshold 4, cool-down 15 minutes, one banner per episode): kept as defaults, with a rising condition added ([U4](track-games/questions.md#u4--when-a-game-gets-hot), [O1](track-games/questions.md#o1--defaults)).
- **The legacy art order** (activity image, then Steam by name): kept for the square cover; heroes prefer a wide picture ([L3](track-games/questions.md#l3--which-art-goes-where)).
- **The legacy name clean-up** (trimmed, one spelling per name, the majority application id): already in the bot's minute counts; the catalogue keys typed names the same way.
- **contracts/games.md:** matching, moderation, surges and events stay; the baseline and members' additions go ([D2](track-games/questions.md#d2--the-contract-change)).

### Drop
- **The signage trigger page** for thresholds: the settings live on the organiser's Games page.
- **The baseline list and members' additions** of today's contract: the catalogue grows from Discord (decision 1).
- **Legacy data of any kind** (#1071).
- **LFG and competition rules:** later ([0031](../decisions/0031-mini-tournaments-after-v1-day-schedules.md); 0022's backlog).

### Invent
- **The catalogue that grows itself,** with Discord's names, the 2-people rule and hide that sticks.
- **The order** (featured, player-time here, followers; the last event's order before any play).
- **A surge that is a rise,** with a 24-hour preview of the settings.
- **The hub's Games tab and one game's page;** the hot game's QR on the hall screen.
- **The organiser's Games page** with "New on the list".

## What the contracts need
- **Breaking, its own PR first (G1, high):** contracts/games.md and its OpenAPI file lose the baseline (`source: baseline`, the shipped list, "baseline entry" merges), members' `POST /api/games/catalogue`, `attendee_additions` and the unmatched list's member view; the text restates how the catalogue grows (decisions 1–3). Nothing built consumes the removed parts. The maintainer accepts it ([D2](track-games/questions.md#d2--the-contract-change)).
- **Additive, each with its code ([0029](../decisions/0029-additive-contracts-ship-with-consumers.md)):**
  - games.md (G2): `featured` (setting), the order of `GET /api/games/catalogue`, `source: discord | players`, `seen_by` and `listed` on an entry, Show now, the organiser's search of Discord's list, clone; (G4) `surge_rise`, the settings preview read, the `game` topic's registration.
  - bot.md (G3): `image_url` and, for typed names, `seen_by` per activity in `bot.activities.counted`; an internal read of player-time per game over the whole event for every game.
  - notify.md (G2): an internal read of follower counts per entity of a topic (counts only).
  - screen.md (G7): a cover per row of `top_games`; `hot_game`'s QR to the game's page.
- **No migration is destructive:** the module's tables are new; the bot keeps its typed-name sets in its live state (Valkey), not in a table.

## Proposed issue changes
Epic #66 is input, not scope: it was written for the old Games track and still lists competition rules, which [0031](../decisions/0031-mini-tournaments-after-v1-day-schedules.md) moved out. Proposed, not applied: the lead writes the issues after the session.

- **Epic #66 · keep, rewritten:** its goal loses "competition rules" and LFG; its Planned list becomes G1–G7; its criteria become the exit criteria below.
- **G1 · new · `docs(contracts)`: games.md: the catalogue grows from Discord.** The breaking part of [What the contracts need](#what-the-contracts-need), docs only, its own PR, merged first. Risk: **high** (a breaking contract change; maintainer's accept).
- **G2 · new · `feat(games)`: the games module and the catalogue that grows from Discord.** The container on kit-ts; tables under RLS; the consumer of `bot.activities.counted`; Discord's names (the detectable list in one global cache table, the per-id lookup, the fallback); typed names counted and listed from 2 people; the word filter and the screens' wait for typed names; covers (the art order, two shapes, the copy on the event's files); hide, show, Show now, merge, change the cover, audited; `featured`; the order (the bot's player-time, Notify's follower counts) and its cache; the clone with the series; `games.game.*` events; the demo event's invented games. Carries its additive contract parts (games.md, notify.md). Risk: normal.
- **G3 · new · `feat(bot)`: what the catalogue needs from the bot.** The activity's art and the typed-name `seen_by` in the minute counts; player-time per game over the whole event; the interim naming rule as the fallback while Games does not answer. Carries its additive bot.md parts. Risk: normal (presence data stays in the bot's live state, with its existing retention).
- **G4 · new · `feat(games)`: surges and the follow's push.** The rising rule, the cool-down and the end; `games.surge.*`; the `game` topic's registration with its expiry and texts; `surge_rise` and the preview read; the demo feed's surge and the demo stack's check that it reaches the screen and the hub. Risk: normal.
- **G5 · new · `feat(games)`: the hub's Games pages.** The Games tab (list, one game, the star, the guest view, the states) at 390 and 1280 px, in the hub's frame; the names on one game's page from the bot's read; screenshots held against sheets 02, 03, 04 and 10. Risk: normal.
- **G6 · new · `feat(games)`: the organiser's Games page.** Featured (add, drag, remove), New on the list, All games with its menu, the hot-games settings with the preview, the merge and hide dialogs, the word list; screenshots held against sheets 05, 06 and 10. Risk: normal.
- **G7 · new · `feat(screen)`: the catalogue's covers and the hot game's QR.** `now_playing`'s card art and `top_games`' row covers from the catalogue's covers (followed through `games.game.*`), the hot game's QR in the hero; screenshots at 1920 × 1080 and 2560 × 1440 held against sheets 07, 08 and 09. Carries its additive screen.md parts. Risk: normal.

**Order and packages:** G1 alone first (high, the accept). Then **the engine** (G3 → G2 → G4, one package: G2 reads G3's additions, G4 builds on G2). Then **the faces** (G5, G6, G7, one package). The two packages after G1 depend in that order; nothing else in the platform waits for them.

### Decision trace
Every question maps to an issue; the full table is in [the question bank](track-games/questions.md#decision-trace).

| Issue | Questions |
|---|---|
| G1 | U10, D2 |
| G2 | U9, L3, D1, D3, D4, D6, D7, D8, D9, E1, E2, E4, E5, E6, E8, E9, O3, O4, O5 |
| G3 | D4, D5, D7, D10 |
| G4 | U4, U5, U6, L4, D11, E3, O1, O5, P2 |
| G5 | U1, U2, U3, L2, L7, E2, E7 |
| G6 | U7, U8, U9, L7, E1, E7, O2 |
| G7 | L1, L3, L5, L6 |
| Epic and plan | P1, P3; O6 (a roadmap note) |

## Proposed exit criteria
The roadmap's, made whole ([P2](track-games/questions.md#p2--the-exit-criterion)): an activity on the test server is matched to a game in the demo tenant's catalogue (a Discord-known game listed at once under Discord's name, a typed name listed once two accounts have played it); a surge reaches the hall screen and the hub; a follower of the game gets the push; and a game the organiser features leads the hub's list and Tournament's picker. On CI the demo event's recorded feed drives the surge and the push.

## Roadmap notes found
- **The plan issue** "docs(briefs): Games track: plan" does not exist yet; the lead opens it when this pack merges ([P3](track-games/questions.md#p3--the-plan-issue)).
- **The roadmap's Games text** still lists "favourites with a notification when many play one" and the catalogue as the contract describes it; after the plan, the line can say "a catalogue that grows from Discord" and drop the baseline.
- **Epic #66** still carries "A catalogue game carries its competition rules" as a criterion; 0031 moved it out, and the lead's update after 0031 has not reached the epic.
- **ADR 0033** (nothing migrated) is pending in #1071; this pack already assumes it.
- **Moderation from Discord** (a `/games` command to hide or merge) is not in this track; a `Roadmap note:` if crews ask for it ([O6](track-games/questions.md#o6--moderation-from-discord)).
- **The App track's pack** drew now playing by game on its Play sheet; with B, that view lives in the Games tab, and Play stays about the player's matches. The App track's plan should say so.

## The question bank
All of them are in [the question bank](track-games/questions.md): 46 questions in six themes, each with options, a recommendation, a status and its issue. Ten **need you** (the list at the top); the other 36 are accepted as recommended unless you object.
