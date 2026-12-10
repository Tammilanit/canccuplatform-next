# Games track · The product owner's decisions

> The record of the product owner's answers to the [Games pack](../track-games.md) (#173), given on the Games Decisions page on 2026-12-10, and of the three changes and three additions the product owner made in the same session. The [Plan](../track-games.md#plan) turns it into the track's design and issue set; where this record's changes and an answer disagree, the changes win.

## The ten questions decided in the session
All ten as recommended.

| Question | Answer |
|---|---|
| [D1](questions.md#d1--a-games-module-or-the-bot) · A games module, or the bot | **A**: a small `games` module (its own container) for the catalogue, the order, the main games, moderation, surges and the Games pages |
| [D2](questions.md#d2--the-contract-change) · The contract change | **A**: one breaking contract PR first, with the product owner's accept: the baseline and members' additions go |
| [U1](questions.md#u1--where-games-lives-in-the-hub) · Where Games lives in the hub | **B**: a Games tab in the hub (direction B), with the product owner's note below |
| [U4](questions.md#u4--when-a-game-gets-hot) · When a game gets hot | **B**: level and rising, +2 in 10 minutes by default |
| [D5](questions.md#d5--two-different-people) · "Two different people" | **A**: the bot counts different members per typed name (made obsolete by change 1 below) |
| [E1](questions.md#e1--a-typed-name-on-the-hall-screens) · A typed name on the hall screens | **B**: after an organiser has seen it, with a word filter (made obsolete by change 1 below) |
| [L3](questions.md#l3--which-art-goes-where) · Which art goes where | **B**: two shapes, the square image in lists and a large picture in heroes, with the product owner's note below |
| [L1](questions.md#l1--a-qr-on-the-halls-hot-game) · A QR on the hall's hot game | **A**: yes, a "Follow it" QR in the hero only |
| [P1](questions.md#p1--the-issue-set) · The issue set | **A**: G1–G7 in three packages, as proposed |
| [P2](questions.md#p2--the-exit-criterion) · The exit criterion | **B**: the roadmap's, plus a follower's push and a main game leading the lists |

## The other 36
No objection: **U2, U3, U5, U6, U7, U8, U9, U10 · L2, L4, L5, L6, L7 · D3, D4, D6, D7, D8, D9, D10, D11 · E2, E3, E4, E5, E6, E7, E8, E9 · O1, O2, O3, O4, O5, O6 · P3** are accepted as recommended in [the question bank](questions.md). The changes below then change parts of U7, U9, D3, D10, E4 and O3; the Plan says which.

## The product owner's notes
- **On U1:** a search in the hub to find favourites and add them; and a main game list per event, for the games played at every occasion of a recurring LAN.
- **On L3:** game imagery must be of high enough quality.

## What the session changed
Three changes, made by the product owner in the same session on 2026-12-10, after the answers above.

1. **The catalogue is Discord's detectable list, nothing else.** A game exists on the platform only if it is on Discord's list of detectable applications (`GET /api/v10/applications/detectable`, cached daily as D3 A, about 25,700 entries). An activity counts when its application id is on the list, or else when its name equals a listed name or alias (case-insensitive). Everything else is not a game: it is not stored as one, counted, listed or shown. No typed games anywhere: no organiser typed adds, no "name-only from 2 players". This replaces decision 3 of 2026-11-28 (name-only activities shown from 2 players) and drops E1 (the word filter and the screens' wait), U7's "Show now", the typed-name `seen_by` (D5) and the typed-name pruning; `source: players` goes from the contract. Search, for organisers and attendees, finds from Discord's list only.
2. **Main games, no limit** (U9 changed from A to B). The organiser's ordered list is called **Main games** in the UI; any number of games. The clone copies it, so a recurring LAN keeps its main games (the U1 note).
3. **The ignore list.** The pack's "hide" (U7, E4 A) becomes **Ignore**: an ignored game is left out of every game count, list, board and surge on the platform, including what is built today: the bot's Top games, Playing now, player-hours and peaks, the stats pages and the screen widgets (`top_games`, `now_playing`, the hot game). Its activity never brings it back. Set by the event admin and the crew: a right `games.ignore.write`, in the crew presets. Audited; un-ignore restores it, counts included (the raw minute counts are kept; only the reads leave it out). The clone copies the ignore list. It is still needed with the Discord-only rule because Discord's list holds things that are not games at a LAN (the Steam client itself, tools like Aseprite).

The two notes became parts of the design too, worded in the Plan: **the hub's search** (a search over Discord's list in the Games tab; following is personal and works for any listed game, played at the event or not) and **the art order** (one shared order with a minimum size per use, nothing upscaled more than 1.5×, a blurred fallback, the organiser may replace a game's art).

## The second round: three additions
After the mockups were liked, the product owner added three things in the same session on 2026-12-10 (this session's additions); the [Plan](../track-games.md#what-the-session-changed) carries them into G2 (data, rights, clone), G5 (hub) and G6 (organiser).

1. **The store link, automatic.** Each catalogue entry carries its store links from Discord's list (`third_party_skus`: Steam 20,065 entries, Xbox 5,170, Epic 2,608, Google Play 1,567). Steam is `https://store.steampowered.com/app/<id>`; other stores only where their id makes a working link (G2 checks each store's link form and drops the ones that do not resolve to a page). The organiser can add or fix a link per game, beside "Change art"; the clone copies it.
2. **Game notes.** Per game, per event, a short Markdown note written by the crew (server addresses, passwords, per-game instructions). Right `games.notes.write`, in the crew presets, audited. Shown only to signed-in members of the event: the hub's one-game page and Tournament's session pages; never on the screens or to guests; in no event payload (read through games' API). The clone copies it. Additive fields in games.md (G2).
3. **The wiki link, replaced in round 3.** Round 2's per-tenant search address with `{name}` is replaced (see "The third round" below).

Tournament gets all three through the catalogue (G2's read), not as fields of its own; a roadmap note asks for its session page. The small-art hero's blurred ground is tinted with the theme's colours (Synthwave), not grey-brown. Mockups: the three existing plan sheets were extended (the organiser's "Links and notes" dialog at 1280 and 390 px, the hub's one-game page at 390 px).

## The third round: the wiki link becomes automatic
The product owner changed the wiki link on 2026-12-10 (this session's addition); it replaces round 2's search address, which is not kept. G2 (setting, pattern, check, clone), G5 (hub) and G6 (organiser) carry it.

1. **The event's wiki, on the organiser's Games page** (a "Wiki" panel beside Main games and Ignored; not the Integrations page; the module's existing settings right): the wiki's **main page** address, and **one example game page**: the organiser pastes the address of any game's page and picks which game it is. The platform finds the game's name in the address and turns it into a page pattern (`…/wiki/Minecraft` becomes `…/wiki/{Game_Name}`). The name is written in wiki style: spaces become `_`, the first letter capital, other characters URL-encoded. If the name is not found, the organiser types the pattern with `{Game_Name}` (an advanced field). No wiki software is assumed or named.
2. **Per game:** the generated link is shown by default; the crew (`games.notes.write`) can replace it with another address or set "no wiki page". The clone copies the setting and the per-game changes. The link is deterministic: the pattern and the game's name give the same link every time; only the per-game override changes it.
3. **Fallback:** no pattern, or "no wiki page", opens the wiki's main page (the line reads "Our wiki"). No main page set: no wiki link at all.
4. **A missing page, public wikis:** once a day (and when the pattern changes) the games module checks each generated link of the event's listed games with a plain GET, no credentials, through the platform's outbound address guard (tenants.md, Event storage: https, public addresses) and a per-event rate limit. A clear 404 or 410 makes that game fall back to the main page. Still no wiki API: the roadmap note stays.
5. **Shown** where round 2 put it: the hub's one-game page and Tournament's session pages, to signed-in members of the event only.

Mockups: the plan sheets were updated (the organiser's Wiki panel at 1280 and 390 px; the "Links and notes" dialog's wiki line as "From the pattern" with Change and "No wiki page"; the hub's fallback line "Our wiki").

### The round-3 follow-up: LAN-only is detected, not switched
The product owner edited the round-3 comment after the first run began (2026-12-10; this session's addition). It replaces any manual "LAN only" switch and any other private-address rule. G2 (resolution, approval, check, last result) and G6 (Wiki panel) carry it.

1. **Detected.** The games module resolves the wiki's hostname. When it resolves to a private address (RFC 1918, CGNAT, link-local, ULA, Tailscale) the Wiki panel says "Your wiki is on the event's LAN: pages aren't checked", and every game's link shows the small line "Opens on the event's LAN" (the Wi-Fi is optional and may not be part of the LAN; the UI says nothing more). A real case: an event's public wiki name resolves to a 10.x address that only the venue's LAN reaches. Docs and sheets use the placeholder `wiki.example.org`.
2. **The check on a private address, only when approved.** A superadmin may approve that exact wiki hostname for the event (on the superadmin's tenant registry path, like event storage's private endpoint; audited; removable). Then, and only then, the daily check also runs against the private address it resolves to: a plain GET, no credentials, no redirects followed, only the status code used (the page's content is never stored or shown), per-event rate limit, short timeout. Without the approval a private address is never fetched, so the server cannot be used to probe networks through an organiser's pattern.
3. **Unreachable keeps the last result.** A timeout, refused connection or no route is "unknown": each game keeps its last known result (page exists, or fell back to the main page); a game never checked keeps its generated link. Links do not flip when the route is down between events.
4. **Public wikis** stay as in point 4 above: https, public addresses, the daily check, 404 or 410 to the main page.
5. **Roadmap note** (not a ticket): if a venue's LAN wiki can be routed to the server (for example a Tailscale subnet route that shares only the wiki's address), a superadmin approves its hostname and the check works with no new build. Deploy and host work stays the product owner's.

Mockup: the Wiki panel shows the LAN line; the superadmin's approval is a line in the plan text, no new sheet.
