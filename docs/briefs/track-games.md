# Games track brief (research pack)

The research pack for the product owner's brainstorming session on the [Games track](../roadmap.md#8-games) (epic #66), issue #173. It follows the [outline of a research pack](README.md#outline-of-a-research-pack) and its mockup rules, and the product owner's way forward of 2026-12-09 for this track: a **small pack** that starts from what is built and covers only what is left (matching, surges, favourites and their notification), says for each part whether it needs a `games` module at all, keeps LFG, each game's competition rules and any legacy data out, and asks its questions in the new format (every question with a recommendation; a "Decide in the session" list of at most 25; the rest accepted as recommended unless the product owner objects), with a decision trace from every question to a proposed issue. After this merges, the lead runs the session, writes the final plan into this brief (`## Plan`) and writes the track's issues; the product owner accepts the plan before any build starts.

**In this pack**
- This file: the product owner's decisions, what to decide in the session, the goal, what was read, what is built, where each part lives, how others solve it, the legacy in one paragraph, three directions and the recommended one, the flows, every mockup, port / drop / invent, what the contracts need, proposed issues with the decision trace, exit criteria and roadmap notes.
- [track-games/questions.md](track-games/questions.md): the question bank, 46 questions in six themes (U, L, D, E, O, P), each with options, a recommendation, a status (**Needs you** or **Recommended**) and its issue.
- [track-games/](track-games/): 14 sheets, the pack's 11 listed under [Every mockup](#every-mockup) and the Plan's three under [Mockups](#mockups).

> **Plan (2026-12-10):** the product owner's answers and changes are in [track-games/decisions.md](track-games/decisions.md); the [Plan](#plan) above the research adds three `plan-*` sheets and the final issue set.

## The product owner's decisions
Settled before this pack; no question reopens them.

**The games catalogue, 2026-11-28** (on #173). The legacy bot had no catalogue: every 30 s it took each member's "playing" activity as a game, kept the application id most players carried, took cover art from Discord's activity image or else from Steam by name, and ranked the top 10 by player-time. The list grew by itself, and that is kept:
1. **The catalogue grows from Discord by itself.** Every detected "playing" activity enters the event's catalogue; its key is the Discord application id, or the cleaned name when there is none. Cover art: Discord's activity image first, then Steam.
2. **Games Discord recognises are shown at once,** under Discord's official name for the id (its detectable-applications list), never the text a player typed.
3. **Name-only activities are shown from 2 players:** counted from the start, but in lists, boards and stats only once 2 different people at the event have played it. Moderators can hide or merge any game; a hidden game never comes back by its activity.
4. **Sorted by popularity:** player-time at this event (the bot's per-minute counts), then follower count; before an event has data, the previous event of the series (counts only).
5. **Featured games:** organisers tick a list in their own order; those come first wherever people pick from the catalogue (following, the hub, later tournaments); the rest follow by popularity.

> **Plan (2026-12-10):** decision 3 is replaced and decision 1's cleaned-name key goes: the catalogue is Discord's detectable list, nothing else; featured games are **Main games**, with no cap ([What the session changed](#what-the-session-changed)).

contracts/games.md changes to match, additive where it can be.

**The way forward, 2026-12-09** (on #173). Games is in version 1 with a small pack. Start from what is built: the bot's activity tracker and player-hours ([contracts/bot.md](../../contracts/bot.md#counts): player-hours, peaks, the statistics' reset), the screen's top-games widgets, Tournament's game catalogue client and art (`modules/tournament/src/games.ts`, `game-art.ts`), and [contracts/games.md](../../contracts/games.md). Out: LFG and each game's competition rules ([0031](../decisions/0031-mini-tournaments-after-v1-day-schedules.md)), and any legacy data (the platform starts from scratch, #1071). Sheets at 1280 and 390 px; screen sheets at 1920, one at 2560.

## Plan
The product owner answered this pack on the Games Decisions page on 2026-12-10: the ten "Decide in the session" questions as recommended (D1 A, D2 A, U1 B, U4 B, D5 A, E1 B, L3 B, L1 A, P1 A, P2 B), no objection to the other 36, two notes (U1, L3), then three changes in the same session, and a second round of three additions the same day. The record is [track-games/decisions.md](track-games/decisions.md). This plan turns it into the track's design and issue set. The product owner accepts it by accepting this PR. It bounds the track's build: each issue's Room to design is measured against it ([0026](../decisions/0026-briefs-are-research-packs.md)), not against the pack's recommendations below. The research below this section stays as it was, with short pointers where the session overrode it.

### Direction
**B, the games wall** (U1 B), on **a small `games` module** (D1 A): the catalogue, the order, the main games, the ignore list, surges and the Games pages live in `modules/games`; the bot keeps counting, Notify keeps follows, Screen and Moments keep the hot game. The pack's recommendation stands, with the changes below.

### What the session changed
Against the pack's recommendations, flows and sheets:
- **The catalogue is Discord's detectable list, nothing else** (PO 2026-12-10). A game exists on the platform only if it is on Discord's list of detectable applications (`GET /api/v10/applications/detectable`, cached daily as D3 A, about 25,700 entries). An activity counts when its application id is on the list, or else when its name equals a listed name or alias (case-insensitive). Everything else is not a game: it is not stored as one, counted, listed or shown. No typed games anywhere: no organiser typed adds, no "name-only from 2 players". This **replaces decision 3 of 2026-11-28** and the cleaned-name key of decision 1; search, for organisers and attendees, finds from Discord's list only. What it makes obsolete:
  - **dropped by the Discord-only rule:** [D5](track-games/questions.md#d5--two-different-people) (the typed-name `seen_by`) and [E1](track-games/questions.md#e1--a-typed-name-on-the-hall-screens) (the word filter, the organiser's word list and the screens' wait for typed names);
  - **parts dropped:** U7's **Show now**; O3's typed-name pruning (the cap of 5,000 entries per event stays as a guard); D3's per-id lookup and its fallback to "the name most players carry" (an id not on the list is not a game); the planned `source: discord | players` and `seen_by` on an entry, which never reach the contract; the organiser page's **New on the list** (sheet 05), which only existed for typed names; the bot's typed-name sets in its live state.
- **Main games, no limit** (U9 changed from A to B). The organiser's ordered list is called **Main games** in the UI (the product owner's word; `featured` stays the contract's field name); any number of games, ordered by drag and drop. They come first wherever people pick or browse games (the hub, following, Tournament's picker), then the order of decision 4. The clone copies them, so a recurring LAN keeps its main games (the U1 note). L7's word "Featured" becomes "Main games".
- **The ignore list** (PO 2026-12-10). The pack's "hide" (U7, E4 A) becomes **Ignore**: an ignored game is left out of every game count, list, board and surge on the platform, **including what is built today**: the bot's Top games, Playing now, player-hours and peaks (`total_hours` and each hour's top game too), the stats pages and the screen widgets (`top_games`, `now_playing`, the hot game). Its activity never brings it back. Set by the event admin **and the crew**: a right `games.ignore.write`, in the crew presets. Audited; un-ignore restores it, counts included: the raw minute counts are kept and only the reads leave it out. The clone copies the ignore list. It is still needed with the Discord-only rule because Discord's list holds things that are not games at a LAN (the Steam client itself, tools like Aseprite). The contract keeps `status: hidden` as the value of an ignored game, so the bot's built matcher keeps its rule; the page says Ignore.
- **The hub's search** (the U1 note). The Games tab has a search over Discord's list. Following a game is personal and works for **any listed game**, played at the event or not; it does not add the game to the event's lists (a follow of a game nobody has played here shows "Not played here yet" in the person's Following). The push fires when the followed game surges at the event.
- **Art quality** (the L3 note). **One shared art order** with a minimum size per use, in kit-ts for every user:
  - lists (the hub's rows, the organiser page, the screens' Most played rows) use the **square icon** (Discord's application icon from the list);
  - heroes and cards (the hall's hot game, the hub's hot card and a game's page, `now_playing`'s card ground) use a **large picture**: Steam's `library_hero.jpg` (3840×1240) or `capsule_616x353.jpg` through the list's Steam sku, then Discord's cover image;
  - **nothing is upscaled more than 1.5×**: a picture is used only where the drawn width is at most 1.5 times its own; when no picture is big enough, the hero shows a **blurred ground tinted with the theme's colours, with the icon at its real size** ([plan-hero-small-art](track-games/plan-hero-small-art.svg));
  - the organiser can replace a game's art (U7's "change the cover"); the art is copied once to the event's files, re-encoded, on the quota (D7), since screens and pages read images only from the event's hostname. The art comes from the list and Steam, so the bot does not add the activity's image (D7's `image_url` goes).

**A second round, three additions** (PO 2026-12-10, after the mockups were liked). Recorded in [decisions.md](track-games/decisions.md#the-second-round-three-additions); they map to G2 (data, rights, clone), G5 (hub) and G6 (organiser).
- **The store link, automatic.** Each catalogue entry carries its store links from Discord's list (`third_party_skus`: about 20,000 Steam entries, 5,000 Xbox, 2,600 Epic, 1,600 Google Play). Steam is `https://store.steampowered.com/app/<id>`; another store only where its id makes a working link: G2 checks each store's link form against real pages and drops the forms that do not resolve to a page. The organiser can add or fix a link per game (beside "Change art"); the clone copies it.
- **Game notes.** Per game, per event, a short Markdown note written by the crew (server addresses, passwords, per-game instructions). Right `games.notes.write`, in the crew presets like `games.ignore.write`; every save is audited. A note is shown only to **signed-in members of the event**: the hub's one-game page and Tournament's session pages; **never on the screens, never to guests, and in no event payload** (it is read through the games API, with the member's session). The clone copies it. Additive fields in games.md (G2).
- **The wiki link, automatic** (round 3; round 2's tenant search address is replaced, not kept). On the organiser's Games page a **Wiki** panel (the module's existing settings right) holds the wiki's main page and one example game page with the game it belongs to; the platform finds the game's name in the address and builds a page pattern (`…/wiki/{Game_Name}`; the name in wiki style: spaces `_`, first letter capital, the rest URL-encoded; an advanced field to type the pattern when the name is not found). Each game shows the generated link by default; the crew (`games.notes.write`) can replace it or set "no wiki page"; the clone copies both. No pattern or "no wiki page": the link opens the main page ("Our wiki"); no main page: no wiki link. Once a day and when the pattern changes, games checks each generated link with a plain GET (no credentials) through the outbound address guard (tenants.md, Event storage: https, public addresses) and a per-event rate limit; a clear 404 or 410 falls back to the main page. **LAN-only is detected, not switched:** games resolves the wiki's hostname; a private address (RFC 1918, CGNAT, link-local, ULA, Tailscale) makes the Wiki panel say "Your wiki is on the event's LAN: pages aren't checked" and every link show "Opens on the event's LAN". A superadmin may approve that exact hostname for the event (the tenant registry path, like event storage's private endpoint; audited; removable); only then the check also runs on the private address: plain GET, no credentials, no redirects followed, status code only (the content is never stored or shown), rate-limited, short timeout. Without the approval a private address is never fetched. An unreachable wiki (timeout, refused, no route) is "unknown": each game keeps its last result, and a never-checked game keeps its generated link. No wiki software is named and no wiki API is used (a `Roadmap note:` below).
- **Tournament gets all three through the catalogue** (G2's read of the entry), not as fields of its own: its session pages show the store link, the wiki link and the notes from the same entry. A roadmap note below asks the lead to carry that to Tournament's session page.
- **The small-art hero's blurred ground** is tinted with the theme's colours (Synthwave on the demo), not grey-brown.

Every other answer took the pack's recommendation as recorded in [the question bank](track-games/questions.md).

### Mockups
Minimal, by the [mockup rules](README.md#outline-of-a-research-pack): three new sheets in [track-games/](track-games/) (the second round extends them, no new sheet), demo content only (game and player names invented, art abstract), the organiser page in the shell's type scale (#1030). Each was rendered in headless Chromium at its drawn size and checked for text outside its box and overlapping text. The pack's sheets stay as drawn; where they differ (Featured with a cap of 12, New on the list, Show now, Hide and the word list on 05 and 10; hide on 06; typed names on 11), these sheets and this plan win.

| File | What it shows | For whom |
|---|---|---|
| [plan-organiser-games.svg](track-games/plan-organiser-games.svg) | The organiser's Games page at 1280 and 390 px: Main games with no cap, ordered by drag and drop; Add searches Discord's list; Most played here with its menu; the Ignore list with who ignored what and Un-ignore; the Wiki panel (main page, example game page, the pattern found); no typed names, no word list; the game menu with "Links and notes" and its dialog (store link, wiki link "From the pattern" with Change and "No wiki page", notes) at 1280 and 390 px | organisers, crew |
| [plan-hub-games.svg](track-games/plan-hub-games.svg) | The hub's Games tab at 390 and 1280 px: the search over Discord's list, a follow of a game nobody has played here yet, the hot card, Main games, Most played here; one game's page at 390 px with the store button, the wiki link (or "Our wiki") and the crew's notes card | attendees |
| [plan-hero-small-art.svg](track-games/plan-hero-small-art.svg) | The hall's hot game at 2560 × 1440 for a game with only a small icon: a blurred ground tinted with the theme's colours, the icon at its real size, the name, the count and the QR | attendees in the hall |

### The final issue set
Seven tickets, G1–G7 as the pack proposed (P1 A), updated by the changes above. Each subsection is the text the lead copies into the tracker after this merges. Every issue keeps the standard Room to design: the criteria are the floor, the bound is this plan. Additive contract parts ship with the code that uses them ([0029](../decisions/0029-additive-contracts-ship-with-consumers.md)); only G1 is breaking.

| Issue | Package | Status |
|---|---|---|
| G1 · the contract: the catalogue is Discord's list | 1 (alone) | new |
| G3 · what the catalogue needs from the bot | 2, the engine | new |
| G2 · the games module and the catalogue | 2, the engine | new |
| G4 · surges and the follow's push | 2, the engine | new |
| G5 · the hub's Games tab | 3, the faces | new |
| G6 · the organiser's Games page | 3, the faces | new |
| G7 · the catalogue's art and the hot game's QR on the screens | 3, the faces | new |

#### G1 · docs(contracts): games.md: the catalogue is Discord's detectable list
- **Goal:** the games contract says what the platform builds: a game is an entry of Discord's detectable list, and nothing else; the baseline, members' additions and every typed-name rule go.
- **Criteria:**
  - [ ] contracts/games.md and games.openapi.yaml lose the baseline (the shipped list, `source` with `baseline` and `event`, the "baseline entry" merge rule and its 409 `baseline_entry`, the overlay wording), members' `POST /api/games/catalogue` (Adding a game, 403 `not_a_member`, 409 `game_exists`, the daily limit), the setting `attendee_additions`, and `GET /api/games/activities/unmatched` (an activity not on the list is not stored, so there is nothing to list); the rights line "Adding a game needs only membership" goes.
  - [ ] The text says the catalogue is Discord's list (D3's daily cache) and restates matching: the application id on the list first, else the activity's name equal to a listed name or alias, case-insensitive; everything else is not a game, not stored, counted, listed or shown. No `source: players`, `seen_by`, Show now, typed-name listing, word filter or typed-name pruning anywhere.
  - [ ] The opening paragraph loses "the catalogue gains each game's competition rules" (0031); `games.game.added` loses the attendee wording.
  - [ ] contracts/events.md and contracts/README.md match; no built module consumes what is removed (Tournament reads `id`, `name`, `cover_url`; the bot reads `status`, `discord.application_ids`, `discord.name_aliases`), and the PR says so.
- **Out of scope:** every additive part (G2–G4, G7); code.
- **Risk:** **high**: a breaking contract change; its own PR, merged first, with the maintainer's accept.
- **Decisions:** U10, D2; the Discord-only rule.
- **Mockups:** none.

#### G3 · feat(bot): count only Discord's listed games, leave ignored games out, player-time for the order
- **Goal:** the bot's counts follow the catalogue: only games on Discord's list count, an ignored game is gone from every read the bot serves, and the games module gets player-time per game for its order.
- **Criteria:**
  - [ ] **Only listed games count:** an activity counts when its application id is on Discord's list, or else its name equals a listed name or alias (case-insensitive); everything else is not stored, counted, listed or shown, in the minute counts, `bot.activities.counted`, Playing now, the top games, player-hours, peaks, `total_hours`, the hourly series' `player_hours` and `top_game`, and `others`/`others_hours`. Until G2 serves the catalogue, the bot's interim rule (#916) uses the same daily list, which the bot reads from Discord itself, once a day, with its own cache; once G2 answers, the catalogue's rule decides, and the daily list stays the fallback while Games does not answer (D10 A). bot.md says so; the unmatched entry (`game_id: null`, `name: null`) is no longer sent, which every consumer already handles (it is absent whenever nothing is unmatched), so no field is removed or renamed.
  - [ ] **Ignored games are left out of every read** the bot serves: Top games and Playing now on Discord, `GET /api/bot/stats` and its internal reads, the stats pages, and the screens' feeds (`GET /internal/bot/presence/playing`, `GET /internal/bot/stats/games`). The bot either consumes `games.game.ignored` and `games.game.unignored` or reads the ignore list with a short cache; this ticket picks one and says why. The raw minute counts are kept, so un-ignore restores the game, its past hours included; a test ignores and un-ignores a game and checks every read.
  - [ ] **Player-time for the order** (D4 A): an additive internal read of player-time per game over the whole event, every listed game, from the statistics' reset on.
  - [ ] No typed-name `seen_by` (D5 dropped) and no activity image (D7 changed): neither enters `bot.activities.counted`.
  - [ ] Tested against a fake catalogue and a small stand-in for Discord's list; no real game ids in fixtures.
- **Out of scope:** the catalogue, the ignore list's storage and its page (G2, G6); surges (G4).
- **Risk:** normal: presence data stays in the bot's live state with its retention; no new personal data.
- **Decisions:** D4, D10 (changed), E4 (changed); the Discord-only rule; the ignore list.
- **Mockups:** none.

#### G2 · feat(games): the games module and the catalogue from Discord's list
- **Goal:** `modules/games`: the catalogue as Discord's list, the event's entries, Main games, the ignore list, the art order and the order, so the hub, the organiser page, the screens and Tournament read one source.
- **Criteria:**
  - [ ] `modules/games` on kit-ts (TypeScript, D8 A), its tables under RLS; Discord's detectable list in one **global cache table** exempt from tenancy like the other global tables, refreshed daily (D3 A); the build's first task confirms the endpoint and its limits, and while a refresh fails the last good list stays.
  - [ ] **The event's entries:** a listed game becomes an entry of the event when it is first counted there, added to Main games or ignored; entries carry Discord's name (renamed by the daily refresh unless the organiser named it, E6 A), its ids and aliases, its Steam sku from the list, and its art. Nothing else ever becomes an entry: no typed adds, no name-only rows. The cap of 5,000 entries per event stays (O3).
  - [ ] **Search** of Discord's list (`q=`, by name and alias) for organisers and attendees, paged and cached; it finds only listed games.
  - [ ] **Main games** (`featured`, an ordered list, no cap); the order of `GET /api/games/catalogue`: Main games in their order, then player-time here (G3's read), then followers (Notify's additive read of follower counts per entity, counts only), then the previous event's snapshot before any play (D6). A test pins the order Tournament's picker reads (D9 A).
  - [ ] **The ignore list:** right `games.ignore.write` (also held by event admins through their role; `games.notes.write` is added the same way, see below), added to the crew presets `screen_crew`, `moments_crew` and `tournament_crew` (each preset's line in its contract and admin's preset list; `screen_crew` already carries agenda rights, so a preset holding another module's right is the built pattern); ignore and un-ignore audited through the tenants audit log; `games.game.ignored` and `games.game.unignored` (additive events); an ignored game keeps `status: hidden`, never matches, never surges and never comes back by its activity (E4); its follows stay in Notify.
  - [ ] **The art order** in kit-ts, lifted from Tournament's art copy (`game-art.ts`) for its second user: the square icon for lists; the large picture (Steam's `library_hero.jpg`, then `capsule_616x353.jpg`, through the list's Steam sku, then Discord's cover) for heroes and cards; a minimum size per use, so nothing is drawn wider than 1.5× its own width; when nothing is big enough, the answer says so and the face draws the blurred fallback. The organiser can replace a game's art (the cover upload). Art copied once to the event's files, re-encoded, on the quota (D7).
  - [ ] Merge (E5 A, Discord-listed games included), clone with the series (entries, Main games, the ignore list, merges, art and a snapshot of the order, D6 A), the statistics' reset (E8), archive and delete (E9), the Valkey cache by `catalogue_version` (O4), Games down (E2).
  - [ ] Its additive contract parts with it: games.md (`featured`, the order, search, `games.ignore.write`, the ignore events, the art fields, the links and notes fields and `games.notes.write`, clone), notify.md (the follower counts read), the presets' lines in admin.md, screen.md, moments.md and tournament.md.
  - [ ] **The store link, the wiki link and the notes** (the second and third rounds): each entry carries its store links from the list's `third_party_skus` (Steam `https://store.steampowered.com/app/<id>`; another store only where G2's check of its link form against real pages shows it resolves, and the forms that do not are dropped); an organiser's own store link, per-event Markdown note and wiki override ("no wiki page" or another address) per game; the right `games.notes.write` (event admins through their role, and the crew presets next to `games.ignore.write`), every save audited; the note is returned only to a signed-in member of the event and is in no event payload (an event carries at most whether a note exists, never its text); the event's wiki setting (main page, pattern, derived from an example game page and its game: the name in wiki style, the pattern with `{Game_Name}`, typed by hand when the name is not found), read under the module's existing settings right; the generated link is deterministic from the pattern and the game's name; the clone copies the setting, the overrides and the notes. Tournament reads all of it from the catalogue entry, not from fields of its own. A test shows a guest and an unsigned read get no note, that no `games.*` event carries the text, and that the pattern derivation and the fallbacks (no pattern, no wiki page, no main page) give the stated links.
  - [ ] **The wiki check:** once a day and when the pattern changes, each generated link of the event's listed games gets a plain GET with no credentials, through the platform's outbound address guard (tenants.md, Event storage: https, public addresses) and a per-event rate limit; a clear 404 or 410 makes the game fall back to the main page. **LAN detection:** the wiki's hostname is resolved; a private address (RFC 1918, CGNAT, link-local, ULA, Tailscale) is reported to the Wiki panel and to each link ("Opens on the event's LAN"), and is never fetched unless a superadmin approved that exact hostname for the event (tenant registry path, audited, removable); then the same GET runs against it with no redirects followed, only the status code used, a short timeout and the rate limit. Unreachable (timeout, refused, no route) is "unknown": the game keeps its last result; a never-checked game keeps its generated link. Tests with a stub wiki cover 200, 404, 410, 500, a timeout, a private address without and with approval (no redirect followed, no content kept), and the last result kept when unreachable.
  - [ ] **The demo:** `events/demo/` gains a small stand-in for Discord's list with invented games and clearly fake application ids, used in place of the fetch on the demo stack and in tests (O5, changed: a game exists only if it is on the list, so the demo brings its own list); one of the invented entries is a tool to ignore.
- **Out of scope:** surges (G4); pages (G5, G6); the screens (G7); typed games of any kind.
- **Risk:** normal.
- **Decisions:** U8, U9 (changed), L3 (the art order), D1, D3 (changed), D6, D7 (changed), D8, D9, E2, E4 (changed), E5, E6, E8, E9, O3 (changed), O4, O5 (changed).
- **Mockups:** [plan-organiser-games](track-games/plan-organiser-games.svg) (with the Links and notes dialog), [plan-hub-games](track-games/plan-hub-games.svg) (a game's page), [plan-hero-small-art](track-games/plan-hero-small-art.svg) (the data behind them).

#### G4 · feat(games): surges and the follow's push
- **Goal:** a game gets hot when many people start it at once; its followers hear it, the hall shows it.
- **Criteria:**
  - [ ] The rising rule (U4 B): players ≥ `surge_threshold` **and** up by at least `surge_rise` within the last 10 minutes (off, +2 or +4; default +2), the cool-down and the end as the contract says; ignored games and games not on the list never surge (E3, E4).
  - [ ] `games.surge.started` and `.ended`; the `game` topic registered in Notify with its expiry (U6, D11); the push "<game> is hot" with the large picture where the platform shows images (L4), to followers of the game among the event's members (U5), including people who follow it from the search without it ever having been played here.
  - [ ] Defaults (O1 A); `surge_rise` and the 24-hour preview read (O2) in games.md.
  - [ ] The demo feed's surge and the demo stack's check that it reaches the screen and the hub, and that a follower gets the push (P2).
- **Out of scope:** the organiser's settings page (G6); pages and screens (G5–G7).
- **Risk:** normal.
- **Decisions:** U4, U5, U6, L4, D11, E3, O1, O5, P2.
- **Mockups:** the pack's [04](track-games/04-flow-follow-and-push.svg), [06](track-games/06-organiser-hot-games.svg) (its settings and preview; "Hide" there is Ignore).

#### G5 · feat(games): the hub's Games tab
- **Goal:** the Games tab in the hub, equal on phone and PC: what is hot, Main games, everything ranked by play here, one page per game, a search over Discord's list and the follow star.
- **Criteria:**
  - [ ] The tab (third on a phone, U1 B) and one game's page in the hub's frame, at 390 and 1280 px (amendment 5); the list's form (L2 A); the words of L7 with "Main games" for Featured.
  - [ ] **The search** over Discord's list (the U1 note): finds any listed game; a follow from it works for a game nobody has played at the event and does not put the game on the event's lists; the person's **Following** shows it with "Not played here yet".
  - [ ] Ignored games never appear, in lists, the search's results for the event's ranks, or a game's page (a link to one says "not listed here", E4).
  - [ ] The hot card and a game's page use the art order's large picture, or the blurred fallback with the icon at its real size.
  - [ ] **A game's page carries its links and notes:** a store button (the entry's store link), the wiki link (the event's generated link, the crew's replacement, or "Our wiki" opening the main page when the game has none, has "no wiki page" or its page is missing; no row when the event has no main page), and the crew's notes card with its Markdown rendered. The wiki link and the notes card show only to a signed-in member of the event; a guest sees the page without them (U2); both are read through the games API and never taken from an event or a screen feed.
  - [ ] Guests (U2), names on a game's page (U3), Games down (E2), no Discord server (E7); screenshots held against [plan-hub-games](track-games/plan-hub-games.svg) and the pack's 02, 03, 04 and 10 where this plan does not change them.
- **Out of scope:** the organiser's page (G6); the screens (G7).
- **Risk:** normal.
- **Decisions:** U1 (with its note), U2, U3, L2, L3 (the art order), L7, E2, E7.
- **Mockups:** [plan-hub-games](track-games/plan-hub-games.svg) (the search and a game's page with the store button, the wiki link and the notes card); the pack's [02](track-games/02-hub-games-phone.svg), [03](track-games/03-hub-games-pc.svg), [04](track-games/04-flow-follow-and-push.svg), [10](track-games/10-states.svg).

#### G6 · feat(games): the organiser's Games page
- **Goal:** one page where the organiser orders the main games, ignores what is not a game, fixes art and tunes the hot games; the crew can ignore from it too.
- **Criteria:**
  - [ ] **Main games** with no cap: add by a search of Discord's list, drag to order, remove; they lead the hub and Tournament's picker.
  - [ ] **Most played here**, ranked, each with a menu: add to Main games, change the art, merge, Ignore.
  - [ ] **The Ignore list:** each ignored game with who ignored it and when, and Un-ignore; a crew member with `games.ignore.write` and no other right sees the page with only Ignore and Un-ignore (the Links and notes action follows `games.notes.write` the same way).
  - [ ] **Links and notes:** the game menu gains "Links and notes" beside "Change art" (and on Main games' rows): a dialog with the store link (shown as automatic when it comes from the list, fixable), the wiki line ("From the pattern" with Change and "No wiki page") and the Markdown notes, at 1280 and 390 px; visible to whoever holds `games.notes.write`, and a crew member with only that right sees that action and nothing else of the page.
  - [ ] **The Wiki panel** beside Main games and Ignored (not on the Integrations page; the module's existing settings right): the wiki's main page, one example game page with the game it is, and the pattern the platform found (or an advanced field to type it with `{Game_Name}`), at 1280 and 390 px, with every state of the pattern (found, not found, none) and the LAN line ("Your wiki is on the event's LAN: pages aren't checked") when the hostname resolves to a private address.
  - [ ] The hot-games settings with the 24-hour preview (O2) and the merge dialog, as the pack's sheet 06.
  - [ ] No typed names, no New on the list, no Show now, no word list.
  - [ ] In the shell's type scale (#1030), at 1280 and 390 px; screenshots held against [plan-organiser-games](track-games/plan-organiser-games.svg) and the pack's 06 and 10 where this plan does not change them.
- **Out of scope:** the hub (G5); the screens (G7).
- **Risk:** normal.
- **Decisions:** U7 (changed), U8, U9 (changed), L7, E7, O2.
- **Mockups:** [plan-organiser-games](track-games/plan-organiser-games.svg); the pack's [06](track-games/06-organiser-hot-games.svg), [10](track-games/10-states.svg).

#### G7 · feat(screen): the catalogue's art and the hot game's QR
- **Goal:** the screens draw games with art that holds up in a hall: icons on Most played, a large picture on the hot game and Playing now, and the QR to follow.
- **Criteria:**
  - [ ] `top_games`' rows carry the square icon; `now_playing`'s `card_art` takes the leading game's large picture (L5 A), followed through `games.game.*`; ignored games never reach a box (they are gone from the bot's reads, G3).
  - [ ] The hot game in the hero carries the "Follow it" QR to the game's hub page (L1 A); its ground is the art order's large picture, or, when no picture is big enough, the blurred ground from the icon with the icon at its real size ([plan-hero-small-art](track-games/plan-hero-small-art.svg)).
  - [ ] The same composition at 2560 × 1440 (L6 A); screenshots at 1920 × 1080 and 2560 × 1440, both with a large picture and with the blurred fallback, held against the pack's 07, 08 and 09 and plan-hero-small-art.
  - [ ] Its additive screen.md parts with it.
- **Out of scope:** the catalogue and its art order (G2); Moments' rule (built).
- **Risk:** normal.
- **Decisions:** L1, L3 (the art order), L5, L6.
- **Mockups:** [plan-hero-small-art](track-games/plan-hero-small-art.svg); the pack's [07](track-games/07-screen-surge-1920.svg), [08](track-games/08-screen-surge-2560.svg), [09](track-games/09-screen-covers-and-rail.svg).

### Order: packages by dependency chain
As the pack proposed: **G1 alone** first (high, the maintainer's accept). Then **the engine**, one package: **G3 → G2 → G4** (G2 reads G3's player-time and the bot's rule; G4 builds on G2). Then **the faces**, one package: **G5, G6, G7**. Each package starts after the one before it merges; nothing else in the platform waits for them.

### Exit criteria
The roadmap's, made whole (P2 B): an activity on the test server is matched to a game in the demo tenant's catalogue, a game on Discord's list; **an activity not on Discord's list is not counted, and an ignored game is gone from the hub, the organiser's counts and the screen's Top games**; a surge reaches the hall screen and the hub; a follower of the game gets the push; and a main game leads the hub's list and Tournament's picker. On CI the demo event's stand-in list and recorded feed drive the surge and the push.

### Decision trace
Every question to its ticket. Changed answers say so; the ids the Discord-only rule made obsolete are marked.

| Question | Ticket | | Question | Ticket |
|---|---|---|---|---|
| U1 | G5 (with the search) | | D5 | dropped by the Discord-only rule |
| U2 | G5 | | D6 | G2 |
| U3 | G5 | | D7 | G2 (changed: the art from the list and Steam, no activity image) |
| U4 | G4 | | D8 | G2 |
| U5 | G4 | | D9 | G2 |
| U6 | G4 | | D10 | G3 (changed: the interim rule uses the daily list) |
| U7 | G6 (changed: Ignore; Show now dropped by the Discord-only rule) | | D11 | G4 |
| U8 | G6, G2 (Discord's list only) | | E1 | dropped by the Discord-only rule |
| U9 | G2, G6 (changed: Main games, no cap) | | E2 | G5, G2 |
| U10 | G1 | | E3 | G4 |
| L1 | G7 | | E4 | G2, G3 (changed: Ignore, on every built read) |
| L2 | G5 | | E5 | G2 |
| L3 | G2, G5, G7 (the art order) | | E6 | G2 |
| L4 | G4 | | E7 | G5, G6 |
| L5 | G7 | | E8 | G2 |
| L6 | G7 | | E9 | G2 |
| L7 | G5, G6 ("Main games") | | O1 | G4 |
| D1 | G2 | | O2 | G6 |
| D2 | G1 | | O3 | G2 (changed: typed-name pruning dropped by the Discord-only rule) |
| D3 | G2 (changed: the list is the catalogue; no per-id lookup or name fallback) | | O4 | G2 |
| D4 | G3, G2 | | O5 | G2, G4 (changed: the demo's stand-in list) |
| P1 | the plan | | O6 | none: a roadmap note |
| P2 | G4, all (changed wording) | | P3 | done: this plan's issue, #1078 |

The second round's additions: store links, notes and wiki links map to **G2** (data, the right, audit, clone, the contract fields), **G5** (the hub's game page) and **G6** (the organiser's dialog and Wiki panel); Tournament takes them through G2's read.

### Roadmap notes
- **The roadmap's Games line** can say "a catalogue that grows from Discord's list of detectable games" and drop the baseline.
- **Epic #66** loses competition rules and LFG; its Planned list becomes G1–G7; its criteria become the exit criteria above. The lead rewrites it after this merges.
- **The step 7 tournament's art:** `modules/tournament/src/games.ts` uses Steam's 460×215 `header.jpg`, upscaled on a 2560 hero (noted on #953); it moves to the catalogue's art order once G2 exists.
- **Wiki lookups:** searches or existence lookups through a wiki's API wait until a tenant asks; the plan builds the pattern from an example page and one plain GET per generated link, and names no wiki software.
- **A LAN wiki the server can reach:** if a venue's LAN wiki can be routed to the server (for example a Tailscale subnet route that shares only the wiki's address), a superadmin approves its hostname and the check works with no new build. Deploy and host work stays the product owner's.
- **Tournament's session page:** it should show the store link, the wiki link and the notes from the catalogue entry (G2's read), not store its own. The lead carries this to Tournament's plan (step 7's session page).
- Unchanged from the pack: moderation from Discord stays out (O6); the App track's plan should place now playing by game in the Games tab.

## Decide in the session
> **Plan (2026-12-10):** all ten were decided as recommended, with notes on U1 and L3 and three changes ([decisions.md](track-games/decisions.md), [Plan](#plan)).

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
The games people play at an event ([roadmap](../roadmap.md#8-games)): what is being played now, what is hot, and which games a person cares about, with a push when one of them gets hot. The catalogue fills itself from Discord; organisers only feature games and fix the rare wrong entry. Competitions are Tournament's ([0030](../decisions/0030-finals-integrated-one-tourney-core.md)); LFG and each game's competition rules come later ([0031](../decisions/0031-mini-tournaments-after-v1-day-schedules.md)).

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

> **Plan (2026-12-10):** the bot adds neither the activity's art nor typed-name counts; it counts only Discord's listed games and leaves ignored games out of every read (G3).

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

> **Plan (2026-12-10):** no typed names exist, so "New on the list" and the screens' wait go; the organiser's tasks are Main games and the Ignore list ([plan-organiser-games](track-games/plan-organiser-games.svg)).

## Key flows

### Following a game (attendee)
Games tab → star on a game → "You follow it; we'll tell you when it gets hot; how you hear it: push" → the game gets hot → push "Block Builders is hot: 6 playing right now" → the game's page with its live count and who plays ([sheet 04](track-games/04-flow-follow-and-push.svg)). A guest sees the same list with counts and a sign-in card ([sheet 02](track-games/02-hub-games-phone.svg), C).

### A surge in the hall (attendees in the hall)
Players on one game reach the threshold while rising → `games.surge.started` → for its first minute the hot game takes the hero and its art washes the stage ([sheet 07](track-games/07-screen-surge-1920.svg), [08](track-games/08-screen-surge-2560.svg)); while a crew spotlight holds the hero it takes the rail ([sheet 09](track-games/09-screen-covers-and-rail.svg), B); the ticker says it once. Moments and Screen do this today; only the event is new.

### How an activity becomes a game (the engine)
A member plays → the bot counts the activity each minute, with its art and, for a typed name, how many different people have carried it → the games module finds the game by id or alias, or adds one: a Discord-known id is listed at once under Discord's name; a typed name is counted and listed from 2 people; a hidden game is left out and never comes back ([sheet 11](track-games/11-how-it-works.svg)).

> **Plan (2026-12-10):** an activity is a game only when its id, or else its name, is on Discord's list; nothing else is stored or counted; an ignored game is left out ([What the session changed](#what-the-session-changed)).

### Featuring and fixing (organiser)
Games page → Featured: Add (searches the event's games and Discord's list), drag to order → New on the list: Show now, Merge or Hide → All games ranked by play here, with a menu per game → Settings: hot games with a preview ([sheets 05](track-games/05-organiser-games.svg), [06](track-games/06-organiser-hot-games.svg)).

> **Plan (2026-12-10):** Main games (no cap; Add searches Discord's list) → Most played here with its menu → the Ignore list → Settings ([plan-organiser-games](track-games/plan-organiser-games.svg)).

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

> **Plan (2026-12-10):** three sheets added for the [Plan](#mockups); where the pack's sheets differ from them, they and the Plan win.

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

> **Plan (2026-12-10):** `source: discord | players`, `seen_by`, Show now and the bot's `image_url` and typed-name sets go; G1 also removes `source` and the unmatched list; G2 adds the ignore list's right and events, Main games and the search ([The final issue set](#the-final-issue-set)).

## Proposed issue changes
> **Plan (2026-12-10):** superseded by [the final issue set](#the-final-issue-set) and [its order](#order-packages-by-dependency-chain).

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
> **Plan (2026-12-10):** the track's gate is [Exit criteria](#exit-criteria).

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
