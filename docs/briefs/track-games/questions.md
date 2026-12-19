# Games track: the question bank

The questions for the Games track's brainstorming session ([the brief](../track-games.md)), in the format the product owner set on 2026-12-09: every question has its options and a recommendation. A question marked **Needs you** is on the brief's "Decide in the session" list; every question marked **Recommended** is accepted as recommended unless the product owner objects. Each question names the proposed issue it lands in (G1–G7, [Proposed issue changes](../track-games.md#proposed-issue-changes)), so every decision maps to an issue.

The product owner's decisions of 2026-11-28 on #173 (the catalogue grows from Discord; Discord's names; name-only games from 2 players; sorted by popularity; featured games) and of 2026-12-09 (a small pack; LFG, competition rules and legacy data out) are settled, and no question reopens them. Where a question touches one, it asks only how to build it.

Themes: **U** who uses it and how · **L** look and feel · **D** data and integrations · **E** edge cases and failure · **O** operations and scale · **P** the plan.

## U · Who uses it and how

### U1 · Where Games lives in the hub
**Needs you.** The direction's main choice ([sheet 01](01-directions.svg)).
- **A** No page: a list of switches on the Alerts page (direction A).
- **B** A Games tab in the hub: what is hot, featured, the ranked list, one page per game with its follow star ([sheets 02](02-hub-games-phone.svg), [03](03-hub-games-pc.svg)).
- **C** Inside Play, as a section under the player's matches.

**Recommendation: B.** Play is about my matches and where to go; Games is about the room. A tab is where people look between surges, and where the screen's QR and the push lead. A costs almost as much (the follow API and the order are the same) and nobody finds follows hidden in settings. On a phone the hub shows three tabs and the rest behind "2 more" (the kit's tab bar); Games is third, after Now and Schedule. **The trade-off:** Games takes a main tab, so Play and Alerts move under "2 more" on a phone (sheet 02 shows it); people who use Play or Alerts daily lose one tap. On a PC nothing moves, the tabs all fit ([sheet 03](03-hub-games-pc.svg)). **Issue:** G5.

### U2 · What a guest sees
**Recommended.**
- **A** The same list with counts only, a sign-in card for follows ([sheet 02](02-hub-games-phone.svg), C).
- **B** Nothing: Games needs sign-in.

**Recommendation: A.** The counts are public already (the screens and `GET /api/bot/stats` show them by the info-page mode); a follow needs a person, so only the star asks for sign-in. The page follows the event's info-page mode like every hub page. **Issue:** G5.

### U3 · Names on one game's page
**Recommended.**
- **A** Members see who plays (the bot's read, "Don't show my name" honoured, "and N more"); guests see the count.
- **B** Counts only for everyone.

**Recommendation: A.** It is the built read (contracts/bot.md, Who plays what) with its rules; it is what makes the page worth opening from a push. **Issue:** G5.

### U4 · When a game gets hot
**Needs you.** The surge rule. Today's contract starts a surge when the players reach the threshold; a game that many play all evening then surges once and stays "hot" for hours, and a large event's most played game is hot all weekend.
- **A** Level only, as the contract says (players ≥ threshold, not cooling down).
- **B** Level and rising: players ≥ threshold **and** up by at least `surge_rise` within the last 10 minutes (off, +2 or +4 as chips, [sheet 06](06-organiser-hot-games.svg)).
- **C** Relative to the event: the threshold is a share of the people online.

**Recommendation: B, +2 in 10 minutes by default.** "Many people start one game at once" is a rise, not a level: B keeps the surge a moment worth a push and a screen jump, and the setting can turn it off (A). C is hard to explain on a settings page and does nothing for the always-popular game. It is an additive setting on the contract. **Issue:** G4.

### U5 · Who gets the push
**Recommended.**
- **A** The game's followers among current members, one push per game per cool-down, quiet hours and the hourly cap applying (Notify's rules, built).
- **B** The same, but only those checked in at the venue.
- **C** Everyone with the Games topic on, follow or not.

**Recommendation: A.** It is notify.md's `game` topic as written; people at home playing on the event's server are part of the event too. C turns a follow into noise. **Issue:** G4.

### U6 · How long the push stays useful
**Recommended.**
- **A** It expires when the surge ends (or after 30 minutes, whichever comes first), so quiet hours never deliver a stale "is hot".
- **B** It never expires.

**Recommendation: A.** A push held through quiet hours and sent at 08:00 about a game that went cold at 02:00 is wrong; Notify's expiry carries it. **Issue:** G4.

### U7 · What organisers can do to an entry
> **Plan (2026-12-10):** hide is **Ignore**, on every count including the built reads; Show now is dropped by the Discord-only rule ([Plan](../track-games.md#what-the-session-changed)).

**Recommended.**
- **A** Hide, show again, merge into another game (any game, Discord-named ones too), change the cover, and **Show now** for a typed-name game that has one player so far ([sheet 05](05-organiser-games.svg)).
- **B** Hide and merge only.

**Recommendation: A.** The product owner's decision 3 names hide and merge; Show now is the one extra, for a game the organiser knows is real before a second person plays it (a featured indie game). Changing the cover fixes the rare poor art (L3). Every action is audited. **Issue:** G6.

### U8 · Featuring before anyone plays
**Recommended.**
- **A** Add searches the event's games **and** Discord's list of known games, so an organiser can feature a game days before the event; a featured game is an entry from then on.
- **B** Only games already seen at the event can be featured.

**Recommendation: A.** Featuring is planned before the doors open (the tournament's game, the sponsor's game). Discord's list is already the source of names (D3). **Issue:** G6.

### U9 · How many featured games
> **Plan (2026-12-10):** changed to B: **Main games**, no cap ([Plan](../track-games.md#what-the-session-changed)).

**Recommended.**
- **A** Up to 12, ordered by drag and drop.
- **B** No limit.

**Recommendation: A.** More than a dozen "first" games is no order at all; 12 also fills the hub's featured rows on a PC. **Issue:** G2 (the setting), G6 (the page).

### U10 · Members adding games by hand
**Recommended.**
- **A** Dropped: the catalogue grows by itself (decision 1); a missing game is one nobody played yet.
- **B** Kept as in today's contract, with its rate limit.

**Recommendation: A.** With the catalogue growing from Discord, the add form only invites joke entries; organisers have Show now and Add (U7, U8). Removing it is part of the contract change (D2). **Issue:** G1.

## L · Look and feel

### L1 · A QR on the hall's hot game
**Needs you.**
- **A** The hot game in the hero carries a QR "Follow it" that opens the game's hub page ([sheet 07](07-screen-surge-1920.svg)).
- **B** No QR: the venue rail's hub QR is enough.

**Recommendation: A.** The surge is the moment people want to know more; one scan from the hall to the follow star closes the loop. `hot_game` already links to "the game's follow page in the hub" (contracts/screen.md, Widgets); the QR is that link drawn. Only in the hero, where there is room; the rail fallback ([sheet 09](09-screen-covers-and-rail.svg), B) has none. **Issue:** G7.

### L2 · The hub list's form
**Recommended.**
- **A** A ranked list (cover, name, playing now, hours here, star), over two columns on a PC ([sheet 03](03-hub-games-pc.svg)).
- **B** A card grid of covers.

**Recommendation: A.** By amendment 3's "choose the form first": the order is the information, so a list; covers stay as thumbnails. The hot game and one game's page are the big heroes. **Issue:** G5.

### L3 · Which art goes where
> **Plan (2026-12-10):** B, with the product owner's note: one shared art order with a minimum size per use and a blurred fallback ([Plan](../track-games.md#what-the-session-changed)).

**Needs you.** Decision 1 says the cover comes from Discord's activity image first, then Steam. Discord's activity image is usually a square icon or logo, often small; Steam's header is a wide picture.
- **A** One cover per game, in the decided order, everywhere.
- **B** Two shapes: the square thumbnail in the decided order (Discord first) for list rows; a wide picture for heroes and card grounds (the hot game, the hub's hot card, the game page), Steam's when the game has a Steam id, else the square image blurred as a ground.
- **C** Steam first everywhere.

**Recommendation: B.** It keeps decision 1 for the cover people recognise in a list, and avoids a 512 px icon blown up across a 1920 hero. The organiser can replace either (U7). **Issue:** G2 (the art), G7 (the screens).

### L4 · The push's look
**Recommended.**
- **A** Title "<game> is hot", body "<n> playing right now. Join them?", and the game's wide art as the push image where the platform shows images.
- **B** Text only.

**Recommendation: A.** Web Push shows images on some platforms and ignores them on others, so it costs nothing where unsupported ([sheet 04](04-flow-follow-and-push.svg)). **Issue:** G4.

### L5 · Covers on the everyday screens
**Recommended.**
- **A** Most played gets each game's cover beside its row; Playing now takes the leading game's cover as its card ground under a heavy veil ([sheet 09](09-screen-covers-and-rail.svg), A).
- **B** Covers only on the hot game.

**Recommendation: A.** contracts/screen.md already plans `now_playing`'s `card_art` "once Screen keeps the catalogue's covers"; the row thumbnail is one additive field. The type scale (#1030) does not change. **Issue:** G7.

### L6 · The hot game at 2560
**Recommended.**
- **A** The same composition, every size × 4/3 ([sheet 08](08-screen-surge-2560.svg)).
- **B** More rows or a second panel on the larger screen.

**Recommendation: A.** The screens already scale their grid and type; a surge is one number and one name, which only gains from being larger. The PR checks it at 2560 × 1440 as well as 1920 × 1080. **Issue:** G7.

### L7 · Words people see
**Recommended.**
- **A** Plain event words: "Hot now", "Featured", "Most played here", "Following", "playing right now", "h here".
- **B** The legacy's and the contract's own terms ("surge", "catalogue", "activity") on the pages.

**Recommendation: A.** "Hot now" for a surge, "Featured", "Most played here", "Following", "playing right now", "h here" for player-hours at this event; Finnish strings with the platform's other `fi` texts. No word "surge", "catalogue" or "activity" on any page. **Issue:** G5, G6.

## D · Data and integrations

### D1 · A games module, or the bot
**Needs you.** The product owner asked, for each part, whether it needs a `games` module at all ([sheet 11](11-how-it-works.svg), "Where each part lives").
- **A** A small `games` module (its own container) for the catalogue, the order, the featured list, moderation, surges and the Games pages; the bot keeps counting and naming; Notify keeps follows; Screen and Moments are built.
- **B** The catalogue and surges inside the bot module, which already sees every activity.
- **C** The catalogue inside Tournament, which already has a game picker and art.

**Recommendation: A.** Every consumer already expects it: contracts/games.md, Notify's `game` topic (owner `games`), Moments' and Screen's `games.surge.*`, Tournament's `LANSTAGE_GAMES_URL`, the bot's catalogue rule. B puts moderation pages and Discord's app list into the gateway process, which is already the largest module and the one whose restarts hurt most; C ties the catalogue to the tournament's life. A is small: one consumer of `bot.activities.counted`, one table set, two page groups. What does **not** need the module: counting, player-hours and naming (the bot, built), follows and delivery (Notify, built), the hot game on the screens (Screen and Moments, built). **Issue:** G2.

### D2 · The contract change
**Needs you.** Decision 1 replaces the shipped baseline list and members' additions. Removing them from contracts/games.md is a breaking contract change by AGENTS.md's rule (anything removed or renamed), even though no module serves or calls them yet.
- **A** One breaking contract PR first (G1): remove the baseline, `source: baseline`, `POST /api/games/catalogue` for members, `attendee_additions` and the "baseline entry" merge rule; restate how the catalogue grows. The maintainer accepts it; the additive parts follow with their code.
- **B** Keep the old parts in the contract, unused, and only add.

**Recommendation: A.** A contract that describes a list and a form nobody builds misleads every later reader and reviewer; the change costs one small docs PR and the accept. Nothing built consumes the removed parts (Tournament reads only `id`, `name`, `cover_url` of `GET /api/games/catalogue`, which stays). **Issue:** G1.

### D3 · Discord's names
> **Plan (2026-12-10):** the list is the catalogue itself; the per-id lookup and the name fallback go ([Plan](../track-games.md#what-the-session-changed)).

**Recommended.**
- **A** The module keeps Discord's list of detectable games (refreshed daily, one global cache table, exempt from tenancy like the other global tables) for names and for the organiser's search; an application id not on the list is looked up once by id; if neither answers, the name most players carry, trimmed (the bot's interim rule, #916).
- **B** Only per-id lookups as activities arrive.

**Recommendation: A.** The list serves two jobs (names and U8's search); per-id lookups alone cannot search. The build's first task confirms the two Discord endpoints the lead expects (the detectable list and the per-application lookup) and their limits; the fallback keeps names working if either is gone. **Issue:** G2.

### D4 · Where the order's player-time comes from
**Recommended.**
- **A** The bot: an additive internal read of player-time per game over the whole event, every game, from the statistics' reset on (the counts `GET /api/bot/stats` already folds), plus Notify's follower counts (an additive internal read, counts only).
- **B** The games module sums the per-minute counts it consumes for surges.

**Recommendation: A.** One source for player-time, so the hub's order, the screens' Most played and the Discord page never disagree, and the statistics' reset (a trial before the event) applies everywhere. **Issue:** G3 (the bot's read), G2 (Notify's read and the order).

### D5 · "Two different people"
> **Plan (2026-12-10):** dropped by the Discord-only rule: no typed names, so no `seen_by` ([Plan](../track-games.md#what-the-session-changed)).

**Needs you.** Decision 3 lists a typed-name game once 2 different people at the event have played it. The bus carries counts only, so the games module cannot tell two people from one person twice.
- **A** The bot counts it: for each typed-name activity, how many different members have carried it at this event (a set in its live state, presence data, gone when the event is archived), reported as an additive `seen_by` in `bot.activities.counted`.
- **B** Two at once: listed when one minute counts 2 players.
- **C** Any 2 player-minutes.

**Recommendation: A.** It is what the decision says; B misses two friends who play the same indie game at different hours; C lets one person list a joke by themselves. The set lives where the bot already keeps who plays what, and goes with it. **Issue:** G3.

### D6 · The order before this event has data
**Recommended.**
- **A** Cloning the event from the last one of its series (tenants.md, Series and clone) copies the catalogue's entries, hidden games, merges, featured list and covers, and a snapshot of the source's order (player-time per game, counts only). A first event of a series orders featured games, then by name.
- **B** Read the previous event's counts live from the bot whenever the order is needed.

**Recommendation: A.** Clone is the series' one path between events, already checked for rights on both; a snapshot is one read at clone time, and no read crosses tenants afterwards. **Issue:** G2.

### D7 · The activity's art
> **Plan (2026-12-10):** the art comes from Discord's list and Steam, so the bot adds no `image_url`; the copy to the event's files stays ([Plan](../track-games.md#what-the-session-changed)).

**Recommended.**
- **A** The bot adds the activity's image (the https URL most players' activities carry) to each entry of `bot.activities.counted`; the games module copies the chosen art once onto the event's files (re-encoded, on the event's quota), as Tournament copies its art (#1039), since screens and pages read images only from the event's hostname.
- **B** The games module asks Discord for art itself.

**Recommendation: A.** The bot already holds the activity; the copy is the pattern Tournament built. Lifting Tournament's copy helpers into kit-ts for the two users is allowed by the lean rule (two users); the PR says so. **Issue:** G3 (the field), G2 (the copy).

### D8 · The language of the module
**Recommended.**
- **A** TypeScript on kit-ts.
- **B** Python on kit-py, next to the bot (one language for the Discord side).

**Recommendation: A.** TypeScript on kit-ts, like Screen, Moments and Tournament, so the art code is shared, not copied. **Issue:** G2.

### D9 · Tournament's picker
**Recommended.**
- **A** No change: Tournament keeps listing `GET /api/games/catalogue`.
- **B** Tournament reads its own copy of the order, refreshed by an event.

**Recommendation: A.** No change: Tournament already lists `GET /api/games/catalogue`, which returns the games in the event's order (featured first). A test in G2 pins the order; Tournament's own art chain stays for games the catalogue lacks. **Issue:** G2.

### D10 · The bot's interim naming rule
> **Plan (2026-12-10):** kept, and it uses the same daily Discord list until the catalogue answers (G3, [Plan](../track-games.md#the-final-issue-set)).

**Recommended.**
- **A** Kept as the fallback while the games module does not answer.
- **B** Removed at once: the bot shows no names when Games is down.

**Recommendation: A.** Kept as the fallback while the games module does not answer (the bot's reads stay up when Games is down); once the catalogue answers, its rule alone decides, as contracts/bot.md says. **Issue:** G3.

### D11 · The `game` topic's registration
**Recommended.**
- **A** The games module registers the `game` topic in Notify as notify.md lists it.
- **B** Notify registers it itself, with the games module only sending events.

**Recommendation: A.** The games module registers the `game` topic in Notify as notify.md lists it (personal part, entity `game`, merges through `games.game.merged`), with U6's expiry (`expires_after_minutes`, as the schedule topic uses). No change to Notify's code. **Issue:** G4.

## E · Edge cases and failure

### E1 · A typed name on the hall screens
> **Plan (2026-12-10):** dropped by the Discord-only rule: no typed names reach any surface, so no word filter and no wait ([Plan](../track-games.md#what-the-session-changed)).

**Needs you.** Decision 3 lists a typed-name game from 2 players without anyone looking at it. Two friends can make a rude name appear on the hall's Playing now within minutes.
- **A** As decided: hub, organiser page and screens alike from 2 players; organisers hide what is wrong.
- **B** As decided for the hub, but the screens show a typed-name game only once an organiser has seen it (Show now, or simply left it listed for 10 minutes on the organiser page's "New" list), and every typed name passes a word filter first (the platform has none yet: a short list kept with the module, which organisers extend on the Games page).
- **C** Typed names never reach the screens.

**Recommendation: B.** The hall screen is the one surface a moderator cannot take back from a room full of people; a short delay costs nothing (the game is still counted in "Other games"), and the word filter catches the obvious. **Issue:** G2 (the rule and the filter), G6 (the "New" list).

### E2 · Games is down
**Recommended.**
- **A** Degrade: one line in the hub, stored names kept, last good screen view-models, surges wait.
- **B** Hide Games from the hub and the screens until it answers.

**Recommendation: A.** The hub says so in one line ([sheet 10](10-states.svg)); Tournament keeps the name it stored (built); the bot falls back to D10; Screen keeps its last good view-models; surges wait. Nothing else breaks. **Issue:** G5, G2.

### E3 · The bot or Discord is down
**Recommended.**
- **A** No counts, no surges, the order holds; a surge ends only once counts come back low.
- **B** A gap in the counts ends every surge at once.

**Recommendation: A.** No counts: no new entries, no surges, the order holds. A surge's end needs two intervals below the threshold, so a gap in the counts ends a surge only once counts come back low. **Issue:** G4.

### E4 · A hidden game's activity
> **Plan (2026-12-10):** hide is **Ignore**, and it also leaves the game out of the bot's built reads and the screens ([Plan](../track-games.md#what-the-session-changed)).

**Recommended.**
- **A** Left out everywhere and never re-created by its activity; a link says "not listed here".
- **B** Counted in "Other games" without a name.

**Recommendation: A.** Left out of every count, list and surge, and never re-created by its activity (decision 3, contracts/bot.md). A link to it says "not listed here" and never names it ([sheet 10](10-states.svg)). **Issue:** G2.

### E5 · Merges
**Recommended.**
- **A** Final, as in today's contract; ids, player-time and followers move to the target.
- **B** Reversible for 24 hours (an undo), at the cost of keeping the old entry.

**Recommendation: A.** Final, as in today's contract; the merged game's identifiers, player-time (through the bot's read, which folds by the catalogue) and followers (Notify, built) move to the target. Merging two Discord-named games (a launcher and its game) is allowed. **Issue:** G2.

### E6 · A Discord name changes
**Recommended.**
- **A** The daily refresh renames the entry; an organiser's own name wins.
- **B** Discord's name always wins.

**Recommendation: A.** The daily refresh renames the entry; an organiser's own name for it (set by hand) wins and stays. **Issue:** G2.

### E7 · No Discord server bound
**Recommended.**
- **A** Featured games only, with a pointer to the Discord setup on the organiser page.
- **B** Hide Games from the hub until a server is bound.

**Recommendation: A.** The catalogue is empty apart from featured games; the organiser page points to the Discord setup ([sheet 10](10-states.svg)); the hub shows the featured list. **Issue:** G5, G6.

### E8 · The statistics' reset
**Recommended.**
- **A** The order follows the bot's reset; entries made in a trial stay for organisers to hide.
- **B** A reset also clears the catalogue's entries.

**Recommendation: A.** The order and surges follow the bot's reset: player-time counts from it (D4); surges are live anyway. Entries created during a trial stay (they are games, not counts); an organiser hides what was a test. **Issue:** G2.

### E9 · Archive and delete
**Recommended.**
- **A** Read-only once archived (409 `event_archived`); everything goes with the event.
- **B** Entries kept across events as a shared catalogue.

**Recommendation: A.** An archived event's catalogue is read-only (409 `event_archived`, as the contract says); everything goes when the event is deleted. The games module holds no personal data: counts, entries, and audit actor ids written to the tenants audit log. **Issue:** G2.

## O · Operations and scale

### O1 · Defaults
**Recommended.**
- **A** Surges on; threshold 4; rising +2 in 10 minutes; cool-down 15 minutes; featured empty.
- **B** Surges off until an organiser turns them on.

**Recommendation: A.** Surges on; threshold 4 (the legacy's and the contract's); rising +2 in 10 minutes (U4); cool-down 15 minutes (the legacy's); featured empty. [Sheet 06](06-organiser-hot-games.svg) draws them. **Issue:** G4.

### O2 · The settings preview
**Recommended.**
- **A** A preview of the last 24 hours replayed through the surge rule.
- **B** No preview: the numbers only, tuned live.

**Recommendation: A.** "The last 24 hours with these settings": the games module replays the bot's minute counts it already consumed (kept 48 hours, counts only) through the surge rule and draws how many surges there would have been. **Issue:** G6.

### O3 · How big a catalogue gets
> **Plan (2026-12-10):** the typed-name pruning is dropped by the Discord-only rule; the cap stays ([Plan](../track-games.md#what-the-session-changed)).

**Recommended.**
- **A** Unlisted typed names pruned after 7 days; at most 5,000 entries per event.
- **B** No cap and no pruning.

**Recommendation: A.** Typed names that never reach 2 people are kept as counted, unlisted entries and pruned after 7 days without a player; at most 5,000 entries per event (a cap no LAN should reach; past it, typed names stop being added and the organiser page says so). **Issue:** G2.

### O4 · Load
**Recommended.**
- **A** One consumer per event and one cached list in Valkey, invalidated by `catalogue_version`.
- **B** Every hub read goes to Postgres.

**Recommendation: A.** One consumer of a once-a-minute event per event, one cached list per event in Valkey for the hub and Tournament, invalidated by `catalogue_version`. Nothing here scales with attendees but the hub's reads, which the cache serves. **Issue:** G2.

### O5 · The demo event and tests
> **Plan (2026-12-10):** the demo brings a stand-in for Discord's list with its invented games (G2, [Plan](../track-games.md#the-final-issue-set)).

**Recommended.**
- **A** Invented games with fake application ids and a recorded minute feed in `events/demo/`.
- **B** Tests build their own fixtures, and the demo has no games.

**Recommendation: A.** `events/demo/` gains invented games with clearly fake application ids (never a real game's id: they are Discord ids) and a recorded minute feed that makes one game surge; the demo stack's checks inject that feed. No real game names in fixtures or shots. **Issue:** G2, G4.

### O6 · Moderation from Discord
**Recommended.**
- **A** None in this track: hide and merge stay on the organiser page.
- **B** A `/games` Discord command for hide and merge now.

**Recommendation: A.** None in this track: hide and merge stay on the organiser page. A `/games` command can follow if crews ask. **Issue:** none (a `Roadmap note:` if wanted).

## P · The plan

### P1 · The issue set
**Needs you.** Seven issues (G1–G7, [Proposed issue changes](../track-games.md#proposed-issue-changes)) in three packages: the contract change alone (high: a breaking contract), the engine (G3, G2, G4) and the faces (G5, G6, G7).
- **A** As proposed.
- **B** Fewer issues: one per module (bot, games, screen) plus the contract.

**Recommendation: A.** Each issue is one capability a reviewer can check end to end; the packages still bundle them, so the cost is three runs, not seven. **Issue:** all.

### P2 · The exit criterion
**Needs you.**
- **A** The roadmap's: an activity on the test server is matched to a game in the demo tenant's catalogue, and a surge reaches the screen and the hub.
- **B** A, plus: a follower gets the push, and an organiser features a game that then leads the hub's list and Tournament's picker.

**Recommendation: B.** It proves the two things this track adds beyond the roadmap's line (the follow's loop and the order). On CI the demo feed (O5) drives it; once on the test server with two accounts playing the same game. **Issue:** G4 (the demo check), all.

### P3 · The plan issue
**Recommended.**
- **A** The lead opens the plan issue when this pack merges.
- **B** The plan issue is opened now, beside the pack.

**Recommendation: A.** "docs(briefs): Games track: plan" does not exist yet; the lead opens it when this pack merges, and epic #66 is rewritten from the plan (competition rules removed, as 0031 says). **Issue:** the epic.

## Decision trace

> **Plan (2026-12-10):** the final trace, with the changed and dropped ids, is in [the Plan](../track-games.md#decision-trace).

Every question maps to a proposed issue; the lead copies each decision into its issue's acceptance criteria.

| Issue | Questions |
|---|---|
| G1 `docs(contracts)` the catalogue grows from Discord | U10, D2 |
| G2 `feat(games)` the module and the catalogue | U9, L3, D1, D3, D4, D6, D7, D8, D9, E1, E2, E4, E5, E6, E8, E9, O3, O4, O5 |
| G3 `feat(bot)` what the catalogue needs from the bot | D4, D5, D7, D10 |
| G4 `feat(games)` surges and the follow's push | U4, U5, U6, L4, D11, E3, O1, O5, P2 |
| G5 `feat(games)` the hub's Games pages | U1, U2, U3, L2, L7, E2, E7 |
| G6 `feat(games)` the organiser's Games page | U7, U8, U9, L7, E1, E7, O2 |
| G7 `feat(screen)` covers and the hot game's QR | L1, L3, L5, L6 |
| The epic and the plan | P1, P3; O6 (a roadmap note) |
