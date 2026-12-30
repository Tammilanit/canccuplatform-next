# Finals track brief (research pack)

**Refreshed against main at `79fdd1a1f6c35258e5394055aa84a11e7e3786fc`** (#1310, 2026-12-19). The pack was written on 2026-11-20, before the tourney core, the new bot and the screen redesign. The refresh rewrites [What the platform already has](#what-the-platform-already-has) against main, each claim with its file or issue; adds [Now, and after Go public](#now-and-after-go-public); adds an *On main* line to each key flow, to the contract needs and to each proposed issue; brings the roadmap notes up to date; and marks every question that stays in the [question bank](track-finals/questions.md) answered, answered in part or open, with two new ones (L13, D19). The direction (integrated as it is, [0030](../decisions/0030-finals-integrated-one-tourney-core.md)) and the proposals are kept as the session's input. One mockup panel is redrawn (sheet 18, panel 1: the hub's front door as main draws it); the others are kept ([Every mockup](#every-mockup)). Since 2026-12-17 the Finals track is step 9 of the roadmap (#1259); this file keeps its name. The mini tourney's own repos were not read again: what the pack says about the app, the core's upstream and the legacy bot is as read on 2026-11-20.

The research pack for the product owner's brainstorming session on the [Finals track](../roadmap.md#9-finals) (epic #161), issue #172. It follows the [outline of a research pack](README.md#outline-of-a-research-pack) and its mockup rules, and is built like [step 7's pack](step-7-tournament.md), the nearest relative. After this merges, the lead runs the session over as many rounds as it takes, writes the final plan into this brief (`## Plan`) and writes the track's issues; the product owner accepts the plan before any build starts.

**Revised on 2026-11-20** after the product owner's direction (below): the recommended direction is now **integration** of THE FINALS mini tourney (the app), not the rebuild the first version of this pack proposed. The product owner's two notes of the same day are folded in: the game's name is written THE FINALS, and on the screen Finals keeps the app's own graphics and theming (the venue screen below, [L12](track-finals/questions.md#l12-the-finals-cards-look)). What still holds is kept: the research, the four-way contract table and the facts of the port table. Everything about redesigning the app is marked dropped, with the record of what was weighed left in place.

**In this pack**
- This file: the product owner's direction, goal, what was read, what the platform already has, how others solve it, the legacy in one paragraph, the directions weighed and the recommended one (integration), the platform's flows, what the platform adds around the app, what the stub and the built contracts need, proposed issues and exit criterion, roadmap notes.
- [track-finals/questions.md](track-finals/questions.md): the question bank, 82 questions in six themes, each with options and a recommendation: 47 marked "Dropped (0030)", 31 kept or reworded, 2 new in the revision (D17, D18) and 2 new in the refresh (L13, D19). Of the 35 that stay, five are decided (P1, D15, L12, D18, and U17 since the pack), seven answered in part by main or the roadmap and 23 open. IDs (U2, D9, …) are used throughout.
- [track-finals/](track-finals/): 18 SVG mockups, drawn with the demo event only, and the plan's seven PNG drawings ([The drawings](#the-drawings)). One is the record of the directions weighed (01); five show the platform's side and stay (03, 12, 13, 16, and 18, added after the first review, which draws the hub tile, the hand-off and the unreachable state); twelve are marked dropped: eleven show redesigned app pages, and 14 (the lifecycle) drew the dropped module as a second provider (see [Every mockup](#every-mockup)). Every text that sits in a box carries `data-box` (its box's left and right edge), and a headless Chromium check found no text outside its box.

> **Plan (2026-12-30, #1720):** the product owner answered the bank on 2026-12-30. The [Plan](#plan) below is what step 9 builds; the research under it stays as written, for the record.

## Plan
The product owner answered the Finals questions on 2026-12-30: **P5 A, P3 A, L6 A, L15 A, L14 A with a note, L13 A with a note, U9 A, O4 A**; every other question that stays goes as the pack recommends. Each answer is on its question's *Status (2026-12-30)* line in [the question bank](track-finals/questions.md), with the question as it was asked; L14 and L15 are new. This plan turns the answers into what step 9 builds. The product owner accepts it by accepting this PR. It bounds the step's build: each issue's Room to design is measured against it ([0023](../decisions/0023-step-design-briefs.md)).

[0030](../decisions/0030-finals-integrated-one-tourney-core.md) holds: **the mini tourney stays as it is**, its look, its features and where it runs. It has no licence: its code is read, never copied (no code, styles or pictures of it in this repo). Every season, team and player in this plan, its drawings and its fixtures is made up.

### Direction
Integration, as the pack recommends (P1). Around the unchanged app the platform adds:
- **One connection per event, in the bot** (D19 A): the address, an optional public address for links, and the key the bot already seals (`PUT /api/bot/providers/finals/secret`), set on **a Finals tab on the Discord page** (O4 A), with a test before every save; the rights of the bot's settings (O5).
- **The platform reads** (D17 B): the bot reads the app every 30 s while a season is open or running and every 5 min otherwise, and tells each piece of news once. **Nothing is needed from the app's author** (D9, P4): read on the app at `203104e`, with the bot's bearer, `GET /api/seasons` and `GET /api/seasons/:id` give the teams, the players, the matches, the rounds, the results and the champion.
- **`/finals` exactly as in the old bot** (U17), the channel posts, and a `finals` topic in Notify for "sign-up is open" and the champions that people pick for themselves (U9 A).
- **Four things on the screens** (L6 A): the sign-up card, the teams, the bracket and the champions, in the mini tourney's own look (L12, with the free DINish font), at the times of [When Finals is on the screens](#when-finals-is-on-the-screens). In the bracket, the round being played shows each team and its three players; earlier rounds only the team (L15 A).
- **The champions on the whole screen** (L13 A): gold and red, confetti and fireworks, 10 minutes by default, and the period is a setting ("the period should be configurable", the product owner's note).
- **Later, after Go public:** the link from the visitors' pages that opens the mini tourney signed in (D18 C: never as admin).

### What the session changed
Against the pack's recommendations and its refresh:
- **The step starts now** (P5 A). The roadmap had step 9 wait for Go public's sign-in host (#52, the P5 refresh). Only the visitors' link waits for it; everything else is built now. See the roadmap note below.
- **Tried on a test copy** (P3 A): a test copy of the mini tourney with made-up players, next to our test platform. The real one is connected when our new bot takes over from the old one (`modules/bot/README.md`, The switch), so no test sign-up lands among real players and its key is entered only then.
- **Nothing from the app's author** (D9, P4): the pack recommended agreeing new reads and events with the author first (P4 A). The reads the app already has are enough, so the app does not change and the platform names its own events from what it reads.
- **The connection's settings are a Finals tab on the Discord page** (O4 A), not a card in admin as on [sheet 16](track-finals/16-settings-and-rights.svg). The tab also holds the times on the screens.
- **When the bracket is on the screens** (L14 A, new) and **whose names are in it** (L15 A, new): asked in the session, answered with the table below.
- **The champions' time is a setting** (L13 A and its note): 1 to 60 minutes on the Finals tab, 10 by default.
- **No QR on the sign-up card yet:** the card says to use `/finals` in Discord. The QR comes with the visitors' link (#1725) and opens that row, not the mini tourney.

### The packages
The step's issues are the children of epic #161, each a package of its own (P2, P7: each carries the label of the module it touches).

| Order | Issue | What | Waits for | Risk |
|---|---|---|---|---|
| 1 | #1720 | This plan | — | low |
| 2 | #1721 | The connection, the Finals tab, the news and the demo feed (`module:bot`) | the plan | high |
| 3 | #1722 | `/finals` as in the old bot at `12f2b03`, the channel posts and the alerts (`module:bot`, Notify) | #1721 | high |
| 3 | #1723 | Sign-up, the teams and the bracket on the screens, in the mini tourney's own look (`module:screen`, Moments) | #1721 | normal |
| 4 | #1724 | The champions on the whole screen (`module:screen`, Moments) | #1723 | normal |
| after Go public | #1725 | The link from the visitors' pages, signed in (`module:notify`) | **#52**, and #1722 | high |

- **#1721 first:** it holds the connection and the reader, and gives the others the news, the one internal read for the screens and the fixed demo feed in `events/demo/` (O7). It rewrites `contracts/finals.md` to what is true; `bot.md`, `events.md` and `flags.yaml` change additively.
- **#1722 and #1723 in parallel** after it: they share no files.
- **#1724 after #1723:** it uses the look, the font and the Moments class that #1723 brings, on the same full-screen claim, hold, effects and drain bar as the tournament's champion.
- **#1725 only after Go public** (#52): it needs its sign-in. It asks the bot for a fresh link for the person, so it also comes after #1722. The privacy line (D16) goes with it.

**What waits for Go public:** only the link from the visitors' pages (#1725), with the sign-up card's QR. The rest needs nothing from #52.

**The step's exit** (epic #161): a season runs end to end on the app, with one sign-up through the visitors' link and one through `/finals` on the new bot, its bracket on a venue screen and the champion in Moments. Until the switch it runs on the test copy (P3 A); the visitors' sign-up waits for #1725.

### When Finals is on the screens
How a season runs, from the app's code and README: it has four states, `register`, `active`, `finished`, `cancelled`. It starts when enough players have signed up (or an admin confirms). Nobody sets a match time: the next round is made when a round's results are in, and the players choose the days themselves. So one season can last an evening or many days, with hours or days when nothing happens.

| What happens | On the screens |
|---|---|
| Sign-up opens | The sign-up card for 15 minutes in the main spot; after that a small box now and then while sign-up is open |
| The teams are drawn | The teams for 10 minutes in the main spot |
| A new round begins | The bracket for 5 minutes in the main spot |
| Games are being played (a result, a report or a lobby code within the last hour) | The bracket takes a regular turn |
| The final is being played | The bracket holds the main spot until the champion, or until an hour has passed without news |
| THE FINALS is on in the run of show | The bracket holds the main spot for the whole item |
| Nothing for an hour | Only a small box now and then |
| Champions | The whole screen for 10 minutes |
| Cancelled | Gone at once |

The times are settings on the Finals tab. The event's own tournament keeps the main spot in its own time (L7); the champions are always shown, after the tournament's own full-screen moment.

The issues settle the details inside this table: when a run-of-show item counts as THE FINALS, and that Finals turned off or not connected is gone at once like a cancelled season (#1723); what the champions wait for and what follows them (#1724).

### The drawings
New for the plan, with made-up data; the screens at 1920 × 1080. They win over the pack's older sheets: **[sheet 12](track-finals/12-venue-screen.svg) and [sheet 16](track-finals/16-settings-and-rights.svg) are replaced** ([Every mockup](#every-mockup)).

| File | What it shows | Issue | Replaces |
|---|---|---|---|
| [open.png](track-finals/open.png) | The sign-up card in the main spot: the season, places taken and left, "In Discord, type `/finals` and tap Register" | #1723 | sheet 12, the open card |
| [teams.png](track-finals/teams.png) | The teams in the main spot: each team and its three players, the first round's arena | #1723 | sheet 12, teams drawn |
| [bracket.png](track-finals/bracket.png) | The bracket in the main spot: earlier rounds by team, gold for who advances; the live semi-final with each team's three players; the final to be decided | #1723 | sheet 12, the bracket |
| [side.png](track-finals/side.png) | The bracket's live round and the final beside another box (the run of show) | #1723 | sheet 12, the bracket on the Pulse |
| [champ.png](track-finals/champ.png) | The champions on the whole screen: the team and its three players, gold and red, confetti, the drain bar | #1724 | sheet 12, the champion |
| [conn-1280.png](track-finals/conn-1280.png) | The Finals tab on the Discord page at 1280 px (drawn at 1.5×): the state, Address, Key (saved, never shown again, Replace), Test and save, Open the mini tourney; On the screens: Show Finals and the times | #1721 | sheet 16 |
| [conn-390.png](track-finals/conn-390.png) | The same tab at 390 px (drawn at 2×) | #1721 | sheet 16 |

The tab's "A new round, 5 min" row is newer than its drawings; it is the same kind of row (#1721). The small box has no drawing: its PR shows it (#1723).

### Every answer
By number; each line's reason and the question as asked are on its Status line in [the bank](track-finals/questions.md).
- **Answered by the product owner on 2026-12-30:** [U9](track-finals/questions.md#u9-notifications) A · [L6](track-finals/questions.md#l6-what-the-venue-screen-shows) A · [L13](track-finals/questions.md#l13-the-fit-rule-and-the-celebration-rules-in-the-apps-look) A, the period configurable · [L14](track-finals/questions.md#l14-when-the-bracket-is-on-the-screens) A, with the table above · [L15](track-finals/questions.md#l15-whose-names-are-in-the-bracket) A · [O4](track-finals/questions.md#o4-settings-and-their-defaults) A, a Finals tab on the Discord page · [P3](track-finals/questions.md#p3-the-exit-criterion) A, a test copy · [P5](track-finals/questions.md#p5-order-against-the-bot-the-hub-and-the-apps-track) A, build now but the visitors' link.
- **Decided before, kept:** P1 and D15 (0030), L12 (2026-11-20, the DINish font since), U17 (2026-11-28), D18 (2026-11-20; its open part C).
- **Recommended, taken:** U2, U10, E13, L7, L9, D7, D8, D9 (nothing from the author), D10, D14, D16, D17 (B, the platform reads), D19 (A), E7, E8, E11, O1, O5, O7, O9, P2, P4 (nothing from the author), P6, P7.

### Roadmap notes
- **Roadmap note:** step 9's *Starts after* names step 10 and #52 (`docs/roadmap.md`, 9. Finals). With P5 A the step starts now and only #1725 waits for #52; the same item's *Builds on* still names the hub (step 11), which no package needs. For the lead, as a roadmap change.
- **Roadmap note:** the exit criterion there says "the deployed app"; with P3 A the step runs on a test copy until the switch, and the deployed app is connected then.

## Product owner's direction (2026-11-20)
Recorded as decision 0030 in #680, written in parallel. The product owner's words, in short: the mini tourney is made for one game, THE FINALS; the group uses it at our LAN events and between them; its look, its feel and most of its features stay; it becomes an optional add-on.

- **Finals is integrated as it is, not rebuilt.** The pack's first recommendation, direction C (the module rebuilt on the kit as "the night's show", with new pages and a new look), is not what the product owner wants.
- **Where it runs (1A, sharpened in #683):** hosting is the host's choice: on its own server elsewhere (as we do, off-LAN), or on the same host as the platform as a container beside it; we never host it for other events. The platform talks to it as an external app (the Apps track's level 3, the pilot of #193) and connects per event: an event admin sets the app's address and its bearer secret (encrypted, write-only), and optionally the public address people open (the default is the same address); no app set means Finals is off for that event.
- **The core:** finals-core becomes the general engine for Tournament and Games later, as its own issue. The mini tourney stays on its current core until it chooses to move.
- **Signing in from the platform (decided 2026-11-20):** the platform hands out the same kind of link `/finals` does. An attendee already signed in to the platform (Discord, through the central sign-in) opens Finals from a tile or link in the hub; the platform asks the event's connected app for that person's link through the provider contract (the call the bot's `/finals` makes, with the Discord user id, the name and the role ids) and sends them there, signed in. No bot is needed on that path. `/finals` in Discord stays the second way in, and outside events the app keeps working through the bot as today. The app's sign-in itself does not change.
- **Finals and Tournament stay apart.** A champion shows on the screen and in Moments; no Tournament points.
- **On screen, Finals keeps the app's own look (decided 2026-11-20).** The bracket and champion cards on the venue screen, and the Finals Moments, are not redrawn in the platform's screen theme: they keep the mini tourney's graphics and theming and use THE FINALS' game-specific elements. The platform frame still gives the screen's grid and safe areas, the timing and the widget slot ([the venue screen](#the-venue-screen-attendees-in-the-hall), [L12](track-finals/questions.md#l12-the-finals-cards-look)).
- **What this changes here:** no `finals` module on the kit, no storage, no pages of our own.

## Goal
Finals stays what it is, an optional add-on, and the platform grows the doors around it ([roadmap](../roadmap.md#9-finals)). In it: Discord sign-in through the platform (the hub hands out the app's own link); `/finals` on the new bot through the provider contract; the bracket and the champion as screen cards and Moments rules; a link or tile in the hub; what the app must expose for those (events or reads, through the provider contract or an app interface); the provider contract replacing the provisional stub. Exit: a season runs end to end on the app (the demo event points at a test instance), with one sign-up through the hub's link and one through `/finals` on the new bot, its bracket on a venue screen and the champion in Moments.

The epic's planned items (the module on the kit, the full contract, screen widgets and Moments) are rewritten to the integration; no child issues exist yet, and this pack proposes them ([P2](track-finals/questions.md#p2-the-issue-set)).

## What was read
- **Decisions:** [0025](../decisions/0025-finals-and-games-modules.md) (finals and games apart; the shared core, its licence and how it is pinned; the off-LAN app independent with no sync; the provider contract), [0027](../decisions/0027-product-decisions-2026-11-07-08.md) (joining by venue, link or QR; Discord accounts; 12-month anonymisation; Finals as the Apps track's possible first app), [0022](../decisions/0022-product-vision.md) (the screen is the heart; the phone hub; 1,000–2,000 attendees), [0020](../decisions/0020-best-of-old-freely-new.md), [0004](../decisions/0004-nothing-migrated.md), [0010](../decisions/0010-scope.md) (no tokens in URLs), [0013](../decisions/0013-multi-tenant-core.md), [0015](../decisions/0015-dependency-auditing.md), [0026](../decisions/0026-briefs-are-research-packs.md), [0029](../decisions/0029-additive-contracts-ship-with-consumers.md) and [0024](../decisions/0024-additive-contract-docs-normal-risk.md).
- **The roadmap:** the [Finals track](../roadmap.md#9-finals), its neighbours (Games, App), step 7 ("the mini tourney is not part of it") and the reuse table's mini-tourney and canccubot rows.
- **Legacy inventories:** [the mini tourney](../legacy-inventory/thefinals_mini_tourney.md) in full (features P1–P13 and A1–A18, the seven formats, the 48 routes, data, tests, the 13 known problems, the port table and the tenancy questions), [canccubot](../legacy-inventory/canccubot.md) (the tourney watcher's posts, the finals cards and their 15 and 10 minute windows), the [summary](../legacy-inventory/README.md).
- **The four Finals repos at their current `main`** (read-only; everything that changed since the inventories was read in full):
  - `finals-core` at `9d65a84` (12 Nov, release v1.0.1): the ladder, rankings and team builder as pure ESM functions with typings and their own tests, ISC with its `LICENSE`, released only by a manual workflow as git tags.
  - The off-LAN app (`thefinals_mini_tourney`) at `1a4fe2a` (16 Nov), 37 commits past the inventory's `87d7c81004`: the provider API and the Discord link session (`src/provider.js`, `test/provider.test.js`), Discord sign-in, admins by Discord role, the read gate (`READ_GATE`), individual-only seasons (`INDIVIDUAL_ONLY`), the nickname prefill, availability voting, cancelling and renaming running seasons, fixing names in finished seasons, the registration status line, the SSE keepalive, write and body limits, finals-core at a pinned tag with a pin check and a daily bump workflow, deploy on every merge to `main`. Also its `src/service.js`, `src/app.js`, `src/db.js`, the README and every new test.
  - **The app's look** at `1a4fe2a` (`public/style.css`, read 2026-11-20): no image, icon or font file is shipped, so the look is CSS and one emoji. A dark page (`#12141a`); the bracket on a radial red ladder (`#8c0f1f` to `#4a0710` to `#1a0206`); team bars that are white with a black score cell, gold (`#f7b731`) for the team that advances, grey with a red edge for the one that is out; connectors gold (solid once decided, dashed before) for the winner's path and dashed white for the loser's; the champion card a gold gradient (`#f7b731` to `#b8780a`) with a white edge and a glow, a trophy emoji and the three players ruled apart; pink round labels (`#e6a`), amber live and arena labels (`#ffb84f`, `#fc6`); italic uppercase condensed type (Bahnschrift, with Arial Narrow and Impact behind it: a Windows face the screens may lack); the wordmark THE FINALS with "Mini Tourney" in `#ff4f6d`. Nothing event-specific is in it.
  - The legacy bot (`canccubot`) at `12f2b03` (11 Nov), the seven commits past the inventory's 30 Oct read, all about `/finals`: `bot/cogs/finals.py`, `bot/services/finals_provider.py` and their tests, `bot/utils/link_button.py`, `bot/utils/tourney_guard.py`, the watcher's changes, `docs/ai/areas/finals-commands.md`, and its `finals_cards.py` from the first read.
  - The legacy platform repo (`canccuplatform`) at `0dff5d0` (13 Nov), the 17 commits past the inventory's `d5e3bb4d01`: `docs/contracts/finals-provider-api.md` (the provider API as written) and `tourney-api.md` (the read gate's 401), the plans `issue-157.md` (provider API and link session), `issue-163.md` (extracting finals-core) and the hosting plans (#159, #160, #186, #194), the off-LAN, hosting, deploy and staging runbooks, and `docs/upstream/thefinals_mini_tourney.md` (the upstream CI gate and the core's tag-pin rule). Hosting and deploy files are used as facts only; the pack names no host, domain or id from them.
- **Contracts it builds on:** [finals.md](../../contracts/finals.md) (the provider stub), [tenants.md](../../contracts/tenants.md) (users and identities, joining, series and clone, retention, the info-page mode), [README.md](../../contracts/README.md) (internal paths and the kit's service identity, privacy export and delete), [bot.md](../../contracts/bot.md) (commands per flag), [moments.md](../../contracts/moments.md) (the `finals` class and the `finals_result` rule), [screen.md](../../contracts/screen.md#widgets) (`bracket`), [notify.md](../../contracts/notify.md) (topics), [admin.md](../../contracts/admin.md) (settings, rights, presets) and [games.md](../../contracts/games.md) (the catalogue to come).
- **Briefs and design:** step 7's pack (the tournament kept apart; its #129 "format mix-up" test sent here), step 6's pack (P8: `/finals` under its own flag; D9: the legacy import), step 12's pack (D12 and L11: the finals cards are this track's; L-question: "the tree waits for the Finals track"), the App track pack (P4: modules own their pages in the hub's frame), the [design guideline](../design/README.md) with amendment 3's grids, [widgets.md](../design/widgets.md).
- **The epic and its issues:** #161, #172, the closed #148 (the split and the stub) and #158.
- **The refresh (#1310), main at `79fdd1a1`:** the bot module (`modules/bot`: the command framework, the provider client and secrets, the guard, the switch runbook in its README), `packages/tourney-core`, Moments' rules and presets, Screen's `bracket`, the tournament's screen phases and the celebration rules, the fit rules ([widgets.md](../design/widgets.md#fit-rules)) and the [screen redesign frames](../design/screen-redesign/), Notify's front door, topics and privacy page, admin's sign-in, the contracts (finals, bot, moments, screen, notify, tenants, admin, theming), the roadmap (step 9, with the order the product owner set on 2026-12-19, #1311), decisions 0031 to 0034, and the issues #52, #121, #150, #161, #193 and #763.
- **The direction:** the product owner's of 2026-11-20 (decision 0030, in #680; hosting and the per-event connection, #683; signing in from the platform, the lead's round on this PR) and the Apps track's level 3, the pilot of #193 (named in the direction; the pilot's own interface is not yet written).

## What the platform already has
Rewritten against main at `79fdd1a1` (#1310). **Built** means main has it as this pack needs it; **half** means main has part of it, and the row names the rest; **left** means nothing of it is on main.

| Part | On main | State |
|---|---|---|
| The bot's command framework | Commands declared with a flag, options, subcommands, buttons, forms and error words (`modules/bot/src/lanstage_bot/framework.py:172`); the caller with the server nickname and role ids (`framework.py:55-63`); buttons that keep no state in the container, signed and 15 minutes (`components.py`); link buttons that expire with the provider's link; registered per server by flag (`commands.py:32-50`, "the Finals track adds `/finals`"). Proved by the test command `/trial`, shaped like `/finals` (`modules/bot/tests/trial.py`). #840, step 6 (#121 closed) | built |
| The bot's guard | Every message pings nobody, and text built from others' words keeps only the event's own links (`modules/bot/src/lanstage_bot/guard.py`, ported from the legacy `tourney_guard`; `contracts/bot.md:112`) | built |
| The provider client | One call with the caller's full base and the event's bearer; a provider's 4xx code becomes a reply, a 5xx or a network failure "try again later" (`modules/bot/src/lanstage_bot/providers.py:106-124`) | built |
| The provider's secret | Per event and provider, write-only, sealed with the platform's key, bound to the event and the provider, audited without the value; event-admin role (`PUT`/`DELETE /api/bot/providers/{provider}/secret`, `contracts/bot.md:116-119`, `:311`) | half: no address, public origin, "test connection" or admin page; see [D19](track-finals/questions.md#d19-where-the-events-finals-connection-lives) |
| `/finals` | Not there (`modules/bot/README.md`: "the command is not there"); no `finals` flag in `contracts/flags.yaml`. The switch runbook already lists the legacy behaviours to hold it against (`modules/bot/README.md`, The switch, item 1) | left |
| The provider contract | `contracts/finals.md` is still the provisional stub (`:1-3`), now noting 0030 (`:5`) and the hub as a second caller of `POST {base}/links` (`:7`); no OpenAPI file | half |
| Moments' `finals` class and rules | The class is rank **65** now (#777, `contracts/moments.md:30`, `:37`); `finals_result` is the tournament's final (`:103`, `modules/moments/src/rules.ts:97-120`) and is off while the tournament's Champion preset is on (`contracts/moments.md:269`). Rules are a fixed list in code (`rules.ts:57`) | built (the class); left (`finals_open`, `finals_drawn`, `finals_champion`) |
| Full-screen moments and the celebration rules | Full-screen claims, the hold, the drain bar and the effects (#1184, #1227, #1238; `contracts/screen.md:302-303`); the tournament's champion takes all four effects for its whole hold (`modules/screen/src/compose/tourney.ts:148-155`); effects draw only in templates with an effects slot (`modules/screen/player/src/templates-window.ts:38-48`), which `winner_card` lacks | built, for the tournament; how Finals takes it is [L13](track-finals/questions.md#l13-the-fit-rule-and-the-celebration-rules-in-the-apps-look) |
| The fit rule | Grow, scale to the 33 px floor, condense, at most three pages, "+N more"; text is never cut ([widgets.md](../design/widgets.md#fit-rules), #1088) | built; L13 |
| Screen's `bracket` | Matches with `round` and `winner`, and `columns` by round with `won`, `lost`, `open` (#948, `contracts/screen.md:107`); the tournament's live page draws rounds as columns with the final apart (`templates-window.ts:242`); fed only by the tournament | half: no groups with places or connectors; [D10](track-finals/questions.md#d10-the-screens-bracket-widget) |
| The Pulse hero | Still the screen's hero (`contracts/screen.md`, The Pulse hero) | built |
| A module's own look on the screen | None: a theme picks templates per widget type (`looks`, `contracts/theming.md:178`); the framed `web` asset from the `web_allowlist` exists (`contracts/screen.md:463`, `:474`) | left; [L12](track-finals/questions.md#l12-the-finals-cards-look) |
| Notify's topics | The registry, owned per module (`contracts/notify.md:291`); no `finals` topic (`:36-56`); `finals` is already an accepted source (`modules/notify/src/lanstage_notify/consumer.py:24`) | half |
| The hub | The front door at the event's `/`, served by Notify, with an "At the event" list of links shown per `<module>.enabled` flag (`modules/notify/src/lanstage_notify/front_door_views.py:15-23`, `:189-199`); the Games pages in the hub's frame (#1297); a static privacy page (`/notify/privacy`, `checkin_page.py:236-258`) | half: a Finals row is one more entry in that list; the signed-in hub and the privacy centre are step 11's |
| Signing in | Admin's Discord sign-in, used by the hub's pages too, upserts any Discord user (`modules/admin/src/lanstage_admin/auth.py:222-257`, `modules/games/src/pages/kit.ts:16`); `identify` scope only, no guilds (`discord.py:12-13`); a module reads the person's Discord id and name with `GET /internal/tenants/users/{user_id}` (`contracts/tenants.md:157`). The central sign-in host (#52) and membership (#150) are open | half: enough for D18 C now; tenant-bound sessions, public reach and any role ids wait for #52 |
| Discord role ids for a person | Not kept: the sign-in reads no guilds; the bot keeps status, activities and voice by Discord id, no roles (`live.py`); rights from roles (#763) are not built | left |
| The shared tourney core | `@lanstage/tourney-core` 2.0.0 in this repo (#952), grown from finals-core v1.0.1 with its ISC licence and its author's attribution (`packages/tourney-core/README.md:5`), with a THE FINALS preset (`src/presets/finals.ts`); used by Tournament and Matches. It fixes the `fourqc` guess (`finals.ts:139-145`) and bounds the reshuffle (`src/engine.ts:7`) | built; the app moves to it only when it chooses (0030) |
| The Apps track's level 3 | #193 open, its research pack not started; nothing of it on main | left |
| Demo data | `events/demo/` has no Finals feed | left |

- **Live outside the platform** (as read on 2026-11-20; not re-read): the shared tourney core is **released** (finals-core v1.0.1, git tags, pinned by the app). The mini tourney runs on its own host on the internet, outside any event: every visitor signs in through a 15-minute link from `/finals` that the page swaps for a 7-day session, admins are people holding a listed Discord role, the read gate closes every page and read to anyone without a session, seasons are individual-only there, and it answers the provider API. The legacy bot has a working `/finals` against that API, and its watcher posts the season's news. Under 0030 the platform connects to such an instance per event; the app's own link (`POST /links`) is also how the platform signs a person in.

*Before the refresh:* "So the screen and Moments part can start on what exists (with a demo feed, O7); `/finals` lights up when the bot's framework lands, and the hub tile with its signed-in link when the hub's frame lands (P5)." The framework has landed; the next section is the order now.

## Now, and after Go public
New in the refresh (#1310). **The step's start is decided:** step 9 runs after step 10 and waits for Go public's central sign-in host (#52), "which its sign-in and the hub link need" (the product owner, 2026-12-19; [roadmap](../roadmap.md#9-finals), Starts after, and Order; #1311). So this split does not move the start; it says, inside the step, what needs nothing from #52 and can go first, and what needs #52 (with membership #150 and the signed-in hub of step 11) or the Apps track (#193). Every row needs [D19](track-finals/questions.md#d19-where-the-events-finals-connection-lives) answered first, because it decides which module holds the connection and makes the calls.

| Part | Needs nothing from #52 | Waits for |
|---|---|---|
| **`/finals` in the new bot** (issue 2) | All of it: the command on the framework under a `finals` flag, with the legacy command's tests at `12f2b03` (`tests/bot/test_finals_cog.py`) ported as equivalence tests, as the product owner asked (epic #161); the connection's address and public origin beside the bot's existing secret; the channel posts. The bot runs in Discord and its link button opens the app's own public address, so nothing here needs our HTTPS | nothing; the switch from the legacy bot follows the runbook once it is live (`modules/bot/README.md`, The switch) |
| **The screen cards and Moments** (issue 1) | The rules `finals_open`, `finals_drawn`, `finals_champion` with presets, the additive `bracket` fields on top of `columns`, the cards in the app's look, a demo feed in `events/demo/`, the reads from the app through the connection (D17 B) | the app's author for D9's reads (P4), not the platform; D17 A waits for #193 |
| **The connection settings** | The card in admin with the address, the public address, the secret and "test connection" (the event storage's pattern, `contracts/tenants.md:85-87`), reached on the venue network or the tailnet like the rest of admin today | nothing |
| **The hub link** (issue 3) | The front door's Finals row, the route that asks the app for the person's link with their Discord id and name (`GET /internal/tenants/users/{user_id}`), the origin check and the unavailable state; never admin from the hub (D18 C). The hub's pages sign people in today through admin's sign-in, as the Games pages do, but the product owner's order builds the link on the central sign-in | **#52**: tenant-bound sessions and the hub on a public address, which the product owner named as what the hub link needs. Admin from the hub (role ids) waits for #52's `guilds.members.read` (D18 B) or the bot's role rights (#763, D18 A) |
| **The privacy line** (D16) | A line on today's static privacy page (`/notify/privacy`) | export and delete in the hub: step 11's privacy centre |
| **Events pushed by the app** (D17 A) | — | #193's level-3 connection |

So inside the step only the hub link (and with it Discord sign-in through the platform) waits for #52; `/finals`, the screen and Moments, and the settings need nothing from it and can go first once the step starts and its plan is accepted. Starting them before step 10 is over would be a change to the roadmap's order, the product owner's call.

## How comparable products solve it
| Field | What they do | What we take |
|---|---|---|
| **Esports bracket platforms** | Every bracket shape, check-in, team invites, self-reported scores confirmed by the opponent, a dispute queue for admins | Invites by link, QR or code (U4); two matching reports decide, a queue for the rest (U7, E2); not every bracket shape (U1) |
| **Custom lobbies in team games** | A host makes a private lobby and shares a short code with the other teams | The lobby code on the match's phones, never on a public screen (U8) |
| **Team balancer bots in game communities** | Pick tonight's players, balance teams by a rating, re-roll, swap | The team builder, which the core already has (U13) |
| **Club ladders and rating systems** | A rating per player that moves after each event, with the rule shown | Nothing on the platform: rankings and "why it moved" stay in the app (L8, dropped) |
| **Sports league apps** | A hall of champions across seasons, titles per player | The champions list as a screen card, from the app's list ([L9](track-finals/questions.md#l9-the-champion-moment), [D9](track-finals/questions.md#d9-what-the-app-must-expose), [mockup 13](track-finals/13-champions-and-rankings.svg)) |
| **Arena screens and broadcast overlays** | A draw reveal, a live bracket, a champion moment | The reveal, the bracket as the Pulse hero, the champion takeover (L6, L11) |

The lesson across them: the good ones **let players run their own matches** (codes, reports) and keep a referee for the disputes, **show the bracket as the story** (where am I, who is next, who won), and **make the draw feel fair** (balanced teams, rules shown). The legacy got the first and the third right in a small app; the platform adds the stage.
Under integration the app keeps its own pages, so these lessons are not ours to apply there; what the platform takes is the last row's side: the bracket as the story on the screen, and the champion moment.

## The legacy in one paragraph
A small Node app for one team game, THE FINALS, with teams of three ([inventory](../legacy-inventory/thefinals_mini_tourney.md), read at an older commit; this paragraph is the current head). One season is open at a time; an admin creates it with a format of 3 to 12 teams and a mode: players sign up solo and are drawn into balanced teams, or captains register teams of three nicknames (the off-LAN host allows solo seasons only). Solo players can vote to start early (6 votes) and tick the days they can play over the next three weeks. The app draws the opening groups; teams report the order of each match, two matching reports decide, differing ones wait for the admin; a team sets a 4-character lobby code; later rounds are built automatically and a best-of-three final crowns a champion. A finished season moves each nickname's 0–100 ranking; a team builder forms even teams from that global roster; a champions page counts titles. The bracket engine, the rankings and the builder now come from finals-core at a pinned tag. Since the inventory the app has left the LAN: it runs on the internet, everyone signs in through a link from `/finals` (the shared password is gone; admins by Discord role), writes are rate-limited, a running season can be cancelled and stays in history, a season can be renamed while it runs, and names can be fixed after the finish. Live updates are still a payload-less SSE ping plus polling. It works and is loved; its open problems are rankings and titles keyed by nickname, captains' rights in one browser, no result correction, no audit and an in-process write queue, and it still has three open bugs: a full solo `fourqc` season becomes `four` (a lookup by team count), foreign keys are not enforced, and the `eight` round 2 reshuffle is unbounded (the core's unused `TEAMS_PER_SEASON` is not a bug: it is the app's own, listed under Drop). The legacy bot's `/finals` signs players up through the app's provider API; its watcher posts new seasons, starts and champions, and it showed two screen cards.

### The inventory's known problems at the current head
Under integration they stay the app's own; the platform neither fixes nor inherits them, except where a fix touches what it reads or sends.

| # | Problem (inventory) | Now | Under integration |
|---|---|---|---|
| 1 | A full solo `fourqc` season becomes `four` | Open: the app still finds the format by team count, and the core's `CAPACITY` lists `four` before `fourqc` | The app's; a `Follow-up:` to its author (E9, dropped) |
| 2 | Foreign keys not enforced | Open (the app's SQLite start-up) | The app's |
| 3 | Results cannot be corrected | Open; a cancelled season is kept, not deleted | The app's; no platform part (E4, dropped) |
| 4 | In-process write queue | Open | The app's |
| 5 | Unbounded `eight` reshuffle | Open, and now in the core (v1.0.1) | The core's and the app's author; a `Follow-up:` |
| 6 | Identity is a nickname | Partly: solo sign-ups carry the Discord id; roster, rankings and titles still go by nickname | The app's; the platform sends the Discord id and display name only (D16) |
| 7 | Weak admin auth | Fixed: admin by Discord role in a signed link; 30 writes a minute per address, 10 kb bodies; still no audit | Stays the app's (O10, dropped) |
| 8 | Player rights in one browser | Partly: a Discord session stands in for a solo player's token | The app's |
| 9 | Public start open and on by default | Open | The app's |
| 10 | Untargeted SSE plus polling | Open, with a keepalive ping added | The platform reads once per change and caches (O1, D17) |
| 11 | Schema upgrades in code | Open | The app's |
| 12 | Small issues | Mixed (the core's unused `TEAMS_PER_SEASON`, a fallback ranking table) | The core's author |
| 13 | Code markers | Unchanged | — |

*On main (#1310):* problems 1, 5 and the core's part of 12 are fixed in our core, `@lanstage/tourney-core` 2.0.0 (#952): `fourqc` is never guessed from a team count (`packages/tourney-core/src/presets/finals.ts:139-145`, test `test/finals-q5.test.ts`), the reshuffle stops after `NO_REPEAT_TRIES` with a fixed swap (`src/engine.ts:7`), and `TEAMS_PER_SEASON` is gone. The app still runs its own pin and its own lookup until it chooses to move (0030); the "Now" column is the app as read on 2026-11-20.

## Directions weighed
The first version of this pack weighed three directions, drawn side by side below, for the same moment: 20:40, the groups of four are being played, the final is next. The product owner chose none of them as drawn: [integration](#recommended-direction-integration) is the app as it is, plus doors around it. A, B and C stay as the record of what was weighed.

![Three directions side by side](track-finals/01-directions.svg)

### A · The mini tourney, moved in
The legacy rebuilt one-to-one on the kit: the public page (season picker, bracket, sign-up, reporting) in the hub, the three admin pages in the shell, sign-in instead of tokens and the password, one open season per event, the provider endpoints for `/finals`, the step 12 cards on the screen.
- **Attendees:** the same pages they know, now signed in; the bracket on the phone.
- **Organisers and crew:** the legacy's admin pages, safe (locks, audit) but as dense as before.
- **Venue staff:** the screen shows the open and started cards and nothing while the bracket runs.
- **Trade-offs:** the cheapest; the legacy tests are the spec. But the screen stays quiet for the hour that matters, the seven renderers come along with their fragility, and correction is the minimum the roadmap asks.
- **Cost: S–M.**

### B · One app, two homes
Finals as the first app of the Apps track (0027): one codebase that runs as the off-LAN app and as an installed module, through an app interface the platform offers (sign-in, storage, events, pages); seasons, rankings and champions follow the app wherever it runs.
- **Attendees:** one Finals online between events and at the LAN, the same look in both.
- **Organisers:** one tool all year.
- **Venue staff:** as C on the screen.
- **Trade-offs:** it designs the Apps track's interface before that track has had its session; it has two sign-in models (a bearer secret off-LAN, the platform's sign-in at the event); the off-LAN app's author owns half the code; 0025 says the off-LAN app stays independent with no sync, so B needs a new record first.
- **Cost: L–XL**, and it waits for the Apps track.
- **Why not chosen:** it still rebuilds, and 0030 keeps the app as it is. The part that survives is the app interface, which becomes the Apps track's level 3.

### C · Finals night (not chosen)
The module on the kit with the shared core, made into the night's show. Sign-ups from the screen's QR, the hub, Discord or the crew; a balanced draw revealed on every phone and on the screen; the bracket as the Pulse hero while the season runs; lobby codes and "your match is on" on the phones; teams report by dragging the order, the crew settles disputes and corrects with a reason; rankings that move and say why, carried to the next event; champions on the screen, in Discord and in the series' hall.
- **Attendees:** join in seconds; see their own team the moment it is drawn; one match card with the code; report from their own phone; a champion moment.
- **Organisers and crew:** a season desk led by the next action, the team builder, a queue of what needs them, corrections that show their impact, a crew phone at the stage.
- **Venue staff:** the screen tells the story: open (count and QR), teams drawn, the bracket live, champion.
- **Trade-offs:** more than A: events, three Moments rules, a tree view-model for Screen's `bracket`, a correction rule, invites and guests. Parts wait for the bot (`/finals`) and the hub's frame.
- **Cost: M.**
- **Why not chosen:** the product owner does not want the module rebuilt with new pages and a new look (0030). Of C's parts, what stays is the platform's side: the screen's four moments, the Moments rules and the `/finals` command.

## Recommended direction: integration
**The existing app unchanged, plus what the platform adds around it.** The mini tourney is the best-loved thing in the legacy because it gives a group of friends a real bracket in ten minutes, and the group already knows its look and its feel. What it never had was the room: the screen showed two cards and went dark, and Discord had a bot polling a URL. The platform has spent seven steps building that room (Pulse, Moments, Notify, the hub, the bot), and all of it is waiting for an emitter. Integration plugs the app into the room and touches nothing inside it.

**What the platform adds**
1. **Discord sign-in through the platform (decided).** The platform hands out the same kind of link `/finals` does: a signed-in attendee opens Finals from the hub, the platform asks the event's connected app for that person's link through the provider contract (`POST /links` with the Discord user id, the name and the role ids, the call the bot makes) and sends them there, signed in. No bot on that path, and the app's sign-in does not change; `/finals` stays the second way in ([D18](track-finals/questions.md#d18-sign-in-through-the-platform)).
2. **`/finals` on the new bot, through the provider contract.** The live command keeps its shape; only the provider behind it is configured, by the event's connection ([U17](track-finals/questions.md#u17-the-finals-command), [D7](track-finals/questions.md#d7-how-the-bot-reaches-the-finals-app), [O9](track-finals/questions.md#o9-the-provider-switch)). The checklist for #121 stays (see [Roadmap notes](#roadmap-notes-found)).
3. **The bracket and the champion on the screen and in Moments.** Finals' open and started cards, the bracket as the Pulse hero while a season runs, the champion takeover; each a Moments rule with a preset, the bracket a tree view-model of Screen's `bracket` widget ([L6](track-finals/questions.md#l6-what-the-venue-screen-shows), [L7](track-finals/questions.md#l7-moments-finals-class), [D10](track-finals/questions.md#d10-the-screens-bracket-widget), [mockup 12](track-finals/12-venue-screen.svg)).
4. **A link or tile in the hub** that opens the app signed in (item 1), plus the QR on the screen's open card, which opens the hub's Finals tile, not the app ([U2](track-finals/questions.md#u2-how-people-join-a-season)).
5. **What the app must expose for those.** The events and reads of [D9](track-finals/questions.md#d9-what-the-app-must-expose) (season opened, started, finished with the champion, cancelled, match decided; the bracket and the champions list), carried to the platform by a read now and a push from the pilot ([D17](track-finals/questions.md#d17-how-the-platform-gets-the-apps-news)). They go to the app's author as an agreed request and into the provider contract as additive fields.

**What the platform does not do:** build a `finals` module on the kit, store a season, a team or a ranking, draw any page of the app, or give Tournament points for a champion.

**Design principles**
1. **The app stays itself.** Its look, its feel and most of its features are what the group loves; nothing here redraws it.
2. **The platform is a door and a stage.** It leads people to the app (hub, `/finals`, QR) and shows what happens in it (screen, Moments, Discord posts).
3. **The bot helps, never blocks.** `/finals` is one more door; the hub (signed in) and the QR, which points to the hub's Finals tile, work without it. With the app's read gate its own page is no door on its own, so when the platform cannot reach the app the fallback is `/finals` in Discord while the bot runs, and otherwise a plain "Finals is unavailable right now" state ([E7](track-finals/questions.md#e7-the-bot-is-down-or-the-app-cannot-be-reached)).
4. **Public data only on the platform's surfaces.** Names, places and counts; never a lobby code or a Discord id on a screen ([U10](track-finals/questions.md#u10-spectators)).
5. **Lean.** One contract, no app interface of our own beyond the pilot's, no second game, no mirror into the run of show.

The order of the pieces and what waits for the bot, the hub and the pilot is [P5](track-finals/questions.md#p5-order-against-the-bot-the-hub-and-the-apps-track).

## Key flows
Each flow names its users and its mockup. The mockups use the demo event's names only (Demo Event, Demo Finals, Arena North, Arena South, Team Alpha … Team Iota, Demo Player, Player Two …). Only the platform's flows are kept; the app's own pages are listed under [Every mockup](#every-mockup) as dropped.

### Discord (attendee, organiser)
**What the live command does today** (the legacy bot against the app): one `/finals`, no subcommands, every reply visible only to the caller. Each call reads the status and makes a fresh page link (sending the caller's id, server nickname and role ids). The reply is one status line (season, state, signed up of places or the champion, "you're signed up as …", or "team sign-up is on the page") and a link button, "Open THE FINALS Tourney", that opens the page already signed in; the URL is never in the text. While a solo season is open it adds **Register**, or a red **Withdraw registration** that asks "Withdraw from …?" with Yes / No. Register sends the server nickname cleaned to the app's name rules (letters, digits, spaces, `_ - .`, 18 at most); a taken or unusable name opens a name dialog. "Already signed up", "registration is closed", "no season" and "you can't withdraw now" are plain sentences; anything else, the provider down included, is one "try again later". Buttons expire with the link after 15 minutes. Every reply and post is sent with no mentions and keeps only links to the Finals page. The channel posts (new season, started, champion) carry no link and end with "use `/finals`".

**On the platform** ([U17](track-finals/questions.md#u17-the-finals-command)): **keep** all of it: the one command, the private status line, Register and Withdraw with its Yes / No, the name dialog, the link button, the guard and the posts that point to `/finals`. **Change** only the provider behind it: the app's full base, bearer and public origin, taken from the event's connection ([O9](track-finals/questions.md#o9-the-provider-switch), [D7](track-finals/questions.md#d7-how-the-bot-reaches-the-finals-app)). The app's sign-in does not change, and nothing here waits for the pilot ([D18](track-finals/questions.md#d18-sign-in-through-the-platform)). **Add** the Notify topic beside the posts ([U9](track-finals/questions.md#u9-notifications)).

The sheet is redrawn: the provider option "This event's Finals" is gone (0030: the platform has no provider of its own), and the settings panel now shows the event's connected app read-only, with a link to the connection card. The name dialog shows an input with the typed name and the app's "already taken" reason as a message under it, and a phone view shows the same reply in Discord's phone app. The status line's optional team and next match (U17) are not drawn.

*On main (#1310):* every framework part the sheet draws is built and proved by `/trial` (#840): the caller's nickname and role ids, the private reply, the buttons, the name form, the link button that expires, the provider's error codes as words, the guard. `/finals` itself, its flag and the connection's address are left. The product owner decided U17 on 2026-11-28 (epic #161): the command works exactly like the legacy one, with its tests ported as equivalence tests. The sheet is kept: it draws that shape.

![Discord](track-finals/03-discord.svg)

### The venue screen (attendees in the hall)
Finals are open, teams drawn, the bracket as the Pulse hero from the live round on, champion ([L6](track-finals/questions.md#l6-what-the-venue-screen-shows), [L7](track-finals/questions.md#l7-moments-finals-class), [D10](track-finals/questions.md#d10-the-screens-bracket-widget)). Each moment needs what the app exposes ([D9](track-finals/questions.md#d9-what-the-app-must-expose)); without it the screen shows the open and champion cards only. The sheet's "in the hub" mentions of the champion are the tile (U2).

**Sheet 12 is redrawn in the app's look** (decided 2026-11-20): the open, drawn, bracket and champion cards use the mini tourney's own graphics and theming, not the platform's screen theme, with the bracket large enough to read across the hall.
- **What the cards take from the app:** its palette (the dark red ladder, white team bars with the black score cell, gold for advancing and for the champion, pink round labels, amber for what is live), its italic uppercase type, and THE FINALS' game elements: the trophy, the team bar, the wordmark, the connector styles (solid or dashed, gold or white), the champion card with its three ruled players.
- **What the platform frame still gives:** the screen's grid and 40 px safe area, the timing (the windows, the takeover and the rotation), the widget slot the bracket fills, and the top bar with the event's name, what is next and the clock (the bracket's side boxes of the first draft moved into that bar to give the tree the room).
- **Who draws it:** open, see [L12](track-finals/questions.md#l12-the-finals-cards-look): the platform from the app's look as tokens (recommended), or the app serving its own card.

*On main (#1310):* the Pulse hero is still the screen's hero, and `bracket` now has rounds as `columns` (#948). Since the pack the screens follow the fit rule (text is never cut) and the celebration rules (full-screen claim, hold, drain bar, effects; #1184, #1227), which the tournament's own champion takes. How Finals' cards in the app's look meet them is the new [L13](track-finals/questions.md#l13-the-fit-rule-and-the-celebration-rules-in-the-apps-look). The sheet is kept: it draws the app's look, which L12 decided, and redrawing the champion as a full-screen celebration would answer L13 before the session does.

![The venue screen](track-finals/12-venue-screen.svg)

### Champions (attendees in the hall)
The champion takeover and the champions list in rotation ([L9](track-finals/questions.md#l9-the-champion-moment)). Sheet 13 is redrawn in the app's look: the champions list as a screen card (the newest in gold), the app's own rankings and "My finals" no longer drawn.

*On main (#1310):* nothing on main reads a champions list from the app, and the tournament's champions are its own (`GET /api/tournament/tournaments/{id}/champions`). A list of six seasons fits one box at the floor; a long list pages under the fit rule (L13). The sheet is kept.

![Champions and rankings](track-finals/13-champions-and-rankings.svg)

### The hub tile and the hand-off (attendee)
The one new flow of the platform: the Finals tile in the hub, the platform route that asks the connected app for the person's link and sends them to the app signed in, and the E7 fallback when the app cannot be reached ([U2](track-finals/questions.md#u2-how-people-join-a-season), [D18](track-finals/questions.md#d18-sign-in-through-the-platform), [E7](track-finals/questions.md#e7-the-bot-is-down-or-the-app-cannot-be-reached)). Issue 3's screenshots are held against this sheet.

*On main (#1310):* the hub's front door has no tiles: it is one "At the event" list of links (Food, Play, Games), each shown while its module's flag is on (`modules/notify/src/lanstage_notify/front_door_views.py:15-23`), above the crew's sign-in. **Panel 1 is redrawn** to that list, with Finals as one more row shown while an app is set; panels 2 and 3 are kept. The person's Discord id and name are readable now (`GET /internal/tenants/users/{user_id}`); the route waits for #52 (the product owner's order, #1311), and which module asks the app is [D19](track-finals/questions.md#d19-where-the-events-finals-connection-lives).

![The hub tile and the hand-off](track-finals/18-hub-tile-and-handoff.svg)

### Settings (organiser, event admin)
Only the platform's few settings apply: the connection (the address the platform calls, an optional public address people open with the same default, its bearer secret write-only, a "test connection" check; no address means Finals is off for the event), the card windows, the hub tile (the tile has no toggle of its own: it shows when an app is set, [sheet 18](track-finals/18-hub-tile-and-handoff.svg); [O4](track-finals/questions.md#o4-settings-and-their-defaults), [O9](track-finals/questions.md#o9-the-provider-switch)). The sheet shows those on the page (Finals on the screens, the two card windows, a pointer to the app's own admin pages) with the connection card beside them, and the connection card alone at phone width. The app's own settings (ranking changes, votes to start, who may start a season), its rights and the "Finals crew" role are not drawn as controls: they stay in the app.

*On main (#1310):* the secret is already a bot setting (`PUT /api/bot/providers/{provider}/secret`, event-admin role, `contracts/bot.md:116-119`, `:311`), with no page in admin yet; the address, the public address and "test connection" are left, and main's pattern for them is the event storage target (`contracts/tenants.md:85-87`). The sheet is kept, because its subject (the connection card and the two windows) is unchanged and where the card sits follows D19.

![Settings and rights](track-finals/16-settings-and-rights.svg)

### Every mockup
| File | What it shows | Status |
|---|---|---|
| [01-directions.svg](track-finals/01-directions.svg) | The three directions side by side | the record of what was weighed; C not chosen |
| [02-flow-join.svg](track-finals/02-flow-join.svg) | Screen card → Finals page → joined → the reveal | dropped: the app keeps its own pages (the screen card is in 12) |
| [03-discord.svg](track-finals/03-discord.svg) | `/finals` with its status line and buttons, the name dialog, withdraw, the channel posts, the connected app, a phone view | kept, redrawn |
| [04-teams.svg](track-finals/04-teams.svg) | Name a team, invite, join | dropped: the app keeps its own pages |
| [05-my-match.svg](track-finals/05-my-match.svg) | Match card, lobby code, reporting | dropped: the app keeps its own pages |
| [06-bracket.svg](track-finals/06-bracket.svg) | The public bracket and my path | dropped: the app keeps its own pages (the screen's bracket is in 12) |
| [07-season-desk.svg](track-finals/07-season-desk.svg) | The season desk | dropped: the app keeps its own pages |
| [08-new-season.svg](track-finals/08-new-season.svg) | The new-season form | dropped: the app keeps its own pages |
| [09-team-builder.svg](track-finals/09-team-builder.svg) | Players, balanced teams, swap | dropped: the app keeps its own pages |
| [10-results-and-corrections.svg](track-finals/10-results-and-corrections.svg) | A dispute, a correction, History | dropped: the app keeps its own pages |
| [11-crew-phone.svg](track-finals/11-crew-phone.svg) | The crew phone | dropped: the app keeps its own pages |
| [12-venue-screen.svg](track-finals/12-venue-screen.svg) | Open, teams drawn, the bracket on the Pulse, champion, in the app's own look | replaced (the plan, 2026-12-30) by open, teams, bracket, side and champ below |
| [13-champions-and-rankings.svg](track-finals/13-champions-and-rankings.svg) | The champions list in the app's own look | kept, redrawn; rankings and My finals no longer drawn; the plan builds no list (L9: old champions stay on the mini tourney's page) |
| [14-lifecycle.svg](track-finals/14-lifecycle.svg) | States, surfaces, events, the two providers | dropped: it drew the module as a second provider; the integration's states and events are in D9, and the platform's side in 12, 16 and 18 |
| [15-edge-states.svg](track-finals/15-edge-states.svg) | Six edge states | dropped: the app keeps its own pages |
| [16-settings-and-rights.svg](track-finals/16-settings-and-rights.svg) | Finals settings: the screens, the card windows, the connection card, at desktop and phone width | replaced (the plan, 2026-12-30) by conn-1280 and conn-390 below: a Finals tab on the Discord page (O4 A) |
| [18-hub-tile-and-handoff.svg](track-finals/18-hub-tile-and-handoff.svg) | The hub's Finals tile, the hand-off to the app signed in, the "can't be reached" state (E7) | kept, new in this revision; panel 1 redrawn in the refresh (#1310) to the front door's list of links |
| [17-grids.svg](track-finals/17-grids.svg) | The seasons grid at three widths | dropped: no organiser pages on the platform |
| [open.png](track-finals/open.png) | The plan: the sign-up card in the main spot, with `/finals` | new in the plan (#1723) |
| [teams.png](track-finals/teams.png) | The plan: the teams in the main spot, each with its three players | new in the plan (#1723) |
| [bracket.png](track-finals/bracket.png) | The plan: the bracket in the main spot, the live round with the players (L15) | new in the plan (#1723) |
| [side.png](track-finals/side.png) | The plan: the bracket's live round beside another box | new in the plan (#1723) |
| [champ.png](track-finals/champ.png) | The plan: the champions on the whole screen | new in the plan (#1724) |
| [conn-1280.png](track-finals/conn-1280.png) | The plan: the Finals tab on the Discord page at 1280 px | new in the plan (#1721) |
| [conn-390.png](track-finals/conn-390.png) | The plan: the Finals tab at 390 px | new in the plan (#1721) |

The sheets were drawn by a throwaway script kept out of the repo, as in earlier packs, and are the record, as in earlier packs; sheets 03, 12, 13, 16 and 18 are redrawn in this revision, and the app's own pages and the lifecycle are not drawn again. Rendered in headless Chromium (the Playwright image's fonts), no text with `data-box` runs outside its box on the redrawn sheets (03, 12, 13, 16, 18); the dropped sheets were not rechecked. Screens carry no question numbers, event or path names, ids or typed numbers, and no note to the reader; notes sit in captions and note boxes outside the screens (the [mockup rules](README.md#outline-of-a-research-pack)). 

*Refresh (#1310):* one panel is redrawn, because main now draws it differently: **sheet 18, panel 1**, the hub's front door as main has it (a list of links, not tiles; Finals one more row). Kept as they are, each with its reason in its flow above: 03 (main built the framework for the shape it draws), 12 and 13 (they draw the app's look, which L12 decided; how the cards take the fit and celebration rules is the open L13), 16 (its subject is unchanged; where the card sits follows D19). The dropped sheets are not touched. The redrawn panel was rendered in headless Chromium (the Playwright image) and no text with `data-box` runs outside its box.

## Port, drop or invent
Each with its reason ([0020](../decisions/0020-best-of-old-freely-new.md)). Under 0030 most of the old code is not ported at all: it keeps running where it is.

### Reuse as is
| Legacy | Where it goes | Why |
|---|---|---|
| The whole Finals app: pages, bracket engine, rankings, team builder, reporting, admin pages, season rules | It stays the app, unchanged, where its host runs it; the platform adds doors around it | The product owner's direction: its look, feel and most of its features stay (0030) |
| finals-core at the app's pinned tag | The app's own dependency; it stays on its current core until it chooses to move | The general core for Tournament and Games is its own later issue (0030) |
| The bot's link button (a button that opens the page instead of a long URL in the text) | The bot module's `/finals` reply | Short replies; the URL is never copied around (U17) |
| The bot's guard: no mentions in any message built from Finals data, and only links to the Finals page | A rule of the bot module for every message it builds from the app's data | Season, team and player names are typed by players; a name must never ping a room or carry a link (U17) |
| The bot's name cleaning (letters, digits, spaces, `_ - .`, 18 at most) | The bot cleans and sends; the app judges and gives the reason | One rule, owned by the app (E8) |

### Reuse with changes
| Legacy | Becomes | Why |
|---|---|---|
| The live `/finals`: one command, a private status line, Register or Withdraw with Yes / No, the name dialog | The same on step 6's framework; only the provider is configured (base, bearer, public origin), from the event's connection | It is what players know (U17, O9) |
| The bot's tourney watcher posts (new season, started, champion), which carry no link and point to `/finals` | The bot posts on the app's news under the Finals flag, with no link, ending with "use `/finals`" | Nothing polls from the bot; one door for sign-up and the page (U9, D17) |
| The bot's two finals cards (polled every 30 s, 15 and 10 minute windows) | Moments rules and presets: open, started (teams drawn), champion; the windows as durations | One happening, one owner (L6, L7) |
| The app's look: palette, italic uppercase type, team bars, trophy, connectors, champion card (read from its CSS) | The Finals screen cards and Moments (open, drawn, bracket, champion, champions list) drawn in that look, inside the platform frame (grid, safe areas, timing, widget slot) | The product owner's note of 2026-11-20: Finals keeps the app's own graphics and theming on screen (L12) |
| The app's Discord link session (a 15-minute link swapped for a 7-day cookie) | Unchanged in the app; the platform also asks for it, from the hub, for a person signed in to the platform, and sends them there | "Discord sign-in through the platform", decided (D18) |
| `READ_GATE` on the app's reads | Stays; the platform reads what it shows through the bot's bearer or the pilot's connection, and shows only public data | The screen has no viewer to sign in (U10, D9) |

### Drop
| Legacy | Why |
|---|---|
| The step 12 pack's drawings of the finals cards in the platform's screen theme | The cards keep the app's look (decided 2026-11-20; L12) |
| Everything the first version of this pack rebuilt: a `finals` module on the kit, its storage under RLS, its API, per-event rankings and rosters by person, the clone, the crew role and rights, settings, audit, corrections, teams with invites and guests, the reveal, the season desk, the crew phone, one bracket renderer, "My finals", the games catalogue's arenas | Dropped (0030): the app keeps its own pages and features; the 47 questions about them are marked dropped |
| The bot's link note (`TOURNEY_URL_NOTE`, "LAN only" after a link) | It went with the links in the posts; the hub's link needs no note |
| The health endpoint, the systemd example, the coding-agent config, `TEAMS_PER_SEASON` | The app's own; not product |
| Deploy on merge and the host runbooks | The app's own |

### Invent
| New | Why |
|---|---|
| The provider contract as the external app's contract, with fixtures from the app's tests | The stub described a platform provider that will not exist; the live one is the real one (D8, D14) |
| What the app exposes: events and reads for the open season, the bracket and the champion | The screen and Moments need them; today the app gives the bot only a status (D9) |
| A way for the platform to get that news: a read now, a push from the pilot | The screen must not poll through viewers (D17, O1) |
| Moments rules `finals_open`, `finals_drawn` and `finals_champion` with presets, beside the tournament's `finals_result` | The screen is the heart; one class, nothing renamed (L7) |
| A tree view-model for Screen's `bracket`, drawn in the app's look | The bracket as the Pulse hero (D10, L12) |
| The `finals` Notify topic | Pushes people choose (U9) |
| A tile or link in the hub and a QR on the open card that opens the tile | The doors to the app (U2) |
| The hub's signed-in link: a platform route behind the tile that asks the app for the person's link and sends them there | Discord sign-in through the platform, decided (D18) |
| A demo feed of the app's events and reads in `events/demo/` | Screens and screenshots without the live app (O7) |

## What the stub and the built contracts need
Found while reading the consumers against the stub; each is a proposal for the session, not a change made here.

### The provider contract, four sides
The written contract in the legacy platform repo (`finals-provider-api.md`), the off-LAN app's `src/provider.js` with `test/provider.test.js`, the legacy bot's client (`finals_provider.py`) with its `/finals` cog, and our [finals.md](../../contracts/finals.md), row by row. Our stub copies the written contract word for word except the platform's auth, so the two share a column.

| Part | Written contract · our stub | Off-LAN app (live) | Legacy bot (live) | For the platform |
|---|---|---|---|---|
| Base | Off-LAN `…/api/provider`; platform `<event host>/api/finals` | Mounted at `/api/provider` | One root setting, and the client always adds `/api/provider` | One full base per provider in the bot module: the app's only; the stub's platform base is removed ([D7](track-finals/questions.md#d7-how-the-bot-reaches-the-finals-app)) |
| Auth | Bearer off-LAN; platform: "none, the bot calls it internally" · stub: "the bot module's service auth" | Bearer, compared in constant time; no token set → every route `401` (fails closed); the bot is exempt from the write limit | Sends the bearer when one is set, none otherwise | The app's bearer, from the event's connection, for the bot and the hub's link alike; no platform provider (D7) |
| Commands named | `/finals`, `/finals register`, `/finals cancel` · stub: status, register, cancel, link; `name_taken` "asks for `/finals register name:`" | — | One `/finals`, no subcommands; buttons and a name dialog | Name the one command; `name_taken` opens the name dialog (U17) |
| `GET /status`: which season | Newest not finished, else newest finished | Newest `register` or `active`, else newest `finished`; a cancelled season is never current | Shows what it gets | The app's rule, written into the contract |
| `state` | `register`, `active`, `finished` | The same three on the wire (the app's `cancelled` never reaches it) | Unknown states printed as they come | The same three |
| `registered`, `capacity` | Players or teams; places | After the start, still every solo sign-up, left-out players included | Prints `registered/capacity` unless finished | Say it in the contract: sign-ups, left-out players included |
| `POST …/entries` body | `discord_user_id` a string; `name` the cleaned nickname | `discord_user_id` must be 17–20 digits; `name` 1–18 characters, else `invalid_request`; a teams season → `registration_closed` | Sends the nickname cleaned to letters, digits, spaces, `_ - .`, 18 at most | The 17–20 digit rule and the name rule in the contract and its fixtures; the app judges (E8) |
| Repeat sign-up | `200`, `created: false`, the name ignored | The same; the page's own repeat gets a `409` | "You're already signed up" | The same |
| `GET` and `DELETE …/by-discord/{id}` | `no_season`, `not_registered`; delete only while in `register` | A season id that is not a number → `no_season`; delete also `registration_closed` once the player is in a team | Reads the entry only while a solo season is open; asks Yes / No before the delete | The same |
| `POST /links` body | `discord_username` "the Discord username"; `role_ids` optional | `discord_username` required, not empty; `role_ids` an array of strings; admin decided when the link is made | Sends the **server nickname** as `discord_username`, and every role id, on every `/finals` | Rename the field's meaning to "the name to show" (wording only); the caller is any holder of the connection's bearer, the bot or the hub's link; `role_ids` sent, the app decides admin from them (see below the table) |
| Link URL | `#d=<token>` off-LAN, ~15 min · stub: a plain hub URL on the platform | HMAC-signed token in the fragment; `POST /api/session` swaps it for a 7-day `HttpOnly` cookie; a missing link secret → `500` | A link button, dropped when the URL is not on its public origin | The app's link as live, for `/finals` and for the hub's link (D18); both check the URL is on the app's public origin before they hand it on (O9) |
| Error codes | Seven, `rate_limited` among them | Adds `internal` (`500`) and `invalid_request` with `413` for a body over 10 kb; never `rate_limited` to the bot | Branches on five codes; everything else, a body without a code and a transport failure → "try again later" | Add `internal`; the rest as the app answers |
| Reads outside the provider | `tourney-api.md`: the read gate's `401` is a plain string `error` | The gate on the reads and the live stream; the bot passes with its bearer | The watcher polls and listens with the bearer | Needed for the screen: the app exposes what D9 lists, through the bearer (D9, D17) |
| "Verified against" | "Not yet implemented" · stub: "copies the shapes exactly" | — | — | The contract records the app commit its fixtures pass against (D14) |

None of these is two providers disagreeing on a shape: the code moved on and the written documents stayed behind. Under integration the stub's platform base and auth are never built, so removing them is the one change to a published row; the stub marks them provisional.

*On main (#1310):* the "our stub" side has moved in two places: `contracts/finals.md` now says the platform is a caller, never a provider (`:5`, its platform base and auth marked *superseded by 0030*), and names the hub as the second caller of `POST {base}/links` (`:7`). It still names `/finals register name:` (`:44`). The "For the platform" column's bot side is half built: the bot's client already takes one full base and the event's bearer (`modules/bot/src/lanstage_bot/providers.py:106-124`) and maps a code to a reply and a transport failure to "try again later"; the bearer is stored per event (`contracts/bot.md:116-119`). The app's and the legacy bot's columns were not re-read.

**The link call for a caller that is not the bot** (the hub's link, [D18](track-finals/questions.md#d18-sign-in-through-the-platform)). The app needs no change: `POST /links` checks the bearer, a 17–20 digit `discord_user_id`, a non-empty `discord_username` and an optional `role_ids` array, and never asks who the caller is. What the contract and the platform need:
- **The caller.** The written contract and our stub name only the bot; the contract says any holder of the event connection's bearer may call it, the bot and the platform's hub route alike. Both share the one secret (O9), and the bearer also exempts the hub's calls from the app's write limit, as it does the bot's.
- **The name.** The bot sends the server nickname; the platform sends the user's platform `name` (from their Discord identity). Same field, "the name to show".
- **The role ids.** The bot reads them from the guild member it was called by; the platform's sign-in does not hold them today (tenants keeps the Discord id and name, no guild roles). Without them the app makes the link non-admin, so the call works but a Finals admin coming from the hub is a player there. Where the platform gets the person's role ids in the event's Discord server (the bot module's view of the guild, or a scope at sign-in) is open for the session ([D18](track-finals/questions.md#d18-sign-in-through-the-platform)); until the platform has them, the hub's link is never admin and Finals admins come in through `/finals`.
- **The URL.** The platform checks the returned `url` is on the app's public origin before it sends the person there, as the bot's guard does for its button; the connection holds that origin (O9).
- **No token in the platform's own links (0010).** The hub's tile links to a platform route, never to a stored link; the route makes a fresh link per click and redirects to it. The token is the app's, short-lived and in the URL's fragment (never sent to a server), as with the bot's button; the platform neither stores nor shows it.

1. **The stub's platform provider goes.** The stub has the bot call `https://<event host>/api/finals` and a module answer the entries and links paths; there will be no module, and the live bot could not call that path anyway (its client always adds `/api/provider` to one root). Proposed: the bot module holds one full base per provider, the app's, with its bearer and public origin taken from the event's connection ([D7](track-finals/questions.md#d7-how-the-bot-reaches-the-finals-app), [O9](track-finals/questions.md#o9-the-provider-switch)). The stub is provisional, so this is not a breaking change to a released contract, but it is a change to a published row and the review should look at it. *On main:* half: the stub marks the base superseded (`contracts/finals.md:5`, `:16-22`) and the bot's client takes a full base; the address setting and the removal are left.
2. **A Discord user who never signed in** no longer arises: the app holds the Discord id itself, as today ([D6](track-finals/questions.md#d6-a-discord-sign-up-by-someone-who-never-signed-in) is dropped), so tenants needs no lookup for it. *On main:* unchanged; [0033](../decisions/0033-nothing-migrated-only-the-token-moves.md) also drops the legacy bot's finals state.
3. **Moments' `finals` class** is already used by the tournament's final. Proposed: one class for both, new rules beside `finals_result`, nothing renamed ([L7](track-finals/questions.md#l7-moments-finals-class)). *On main:* left; the class is rank 65 now (#777), and `finals_result` is off while the tournament's Champion preset is on.
4. **Screen's `bracket`** draws heats only. Proposed: an additive tree view-model fed by the app's bracket read ([D10](track-finals/questions.md#d10-the-screens-bracket-widget)). *On main:* half: `bracket` is no longer heats only; it has `round`, `winner` and `columns` (#948), so the tree's additive part is the groups with places, the connectors and the live round.
5. **The app's reads and events** for the screen, and how they reach the platform ([D9](track-finals/questions.md#d9-what-the-app-must-expose), [D17](track-finals/questions.md#d17-how-the-platform-gets-the-apps-news)); and **the link call for the hub** as written above the list ([D18](track-finals/questions.md#d18-sign-in-through-the-platform)). *On main:* left; the hub's caller is named in `contracts/finals.md:7`, its wording and `role_ids` open there too.
6. **The bot's provider setting** (off, or the app) follows the event's connection: the address and a write-only secret the event admin sets, none meaning off ([O9](track-finals/questions.md#o9-the-provider-switch)). *On main:* half: the secret exists in the bot; the address, the public origin and "off" (no `finals` flag in `contracts/flags.yaml`) are left; [D19](track-finals/questions.md#d19-where-the-events-finals-connection-lives).

All other parts of the contract (the reads and events, the platform's republished events, the settings, the link call) are new, so additive. Each part ships with the issue whose code first uses it, as the issue list below says ([0029](../decisions/0029-additive-contracts-ship-with-consumers.md)); the one removal, the stub's platform base, rides with the bot's issue, which is high.

## Proposed issue changes
The epic's planned items are input ([P2](track-finals/questions.md#p2-the-issue-set)). The integration only: no `finals` module on the kit, no storage, no pages of our own. Proposed, not applied: the lead writes the issues after the session.
- **Epic #161 · keep**, its Planned list rewritten to the issues below. "The module on the kit" is dropped, "the full `contracts/finals.md`" is split across the issues that use its parts, and "screen widgets and Moments" becomes issue 1. *On main:* done: #161's Planned list now names sign-in through the platform, `/finals` (exactly like the legacy one, its tests ported as equivalence tests, PO 2026-11-28), the screen cards and Moments in the app's look, and the hub link; no child issues yet.
- **New 1 · `feat(screen)`: Finals on the screens, with the app's contract parts they use.** The way the platform gets the app's news (a read, D17), the tree view-model for `bracket` (D10), the `finals_open`, `finals_drawn` and `finals_champion` rules and presets (L6, L7, L9), the `finals` Notify topic (U9), the demo feed in `events/demo/` (O7), screenshots. It carries the additive contract parts these use, in `contracts/finals.md` (the reads and events the app exposes, D9; the events the platform republishes; the connection settings, O4) and the additive fields in `screen.md`, `moments.md` and `notify.md` ([0029](../decisions/0029-additive-contracts-ship-with-consumers.md)). Risk: normal. *On main:* left, buildable now ([Now, and after Go public](#now-and-after-go-public)). Built under it: the class, the celebration rules and the fit rule, `bracket`'s `columns`, Notify's registry. Two things main adds to it: the cards meet the fit and celebration rules (L13), and the connection setting belongs to whichever module D19 names, which may move it to issue 2.
- **New 2 · `feat(bot)`: `/finals` and the finals posts.** The live command's shape under the Finals flag on step 6's framework (U17): the status line, Register and Withdraw, the name dialog, the link button and the guard; the provider setting with the app's base, public origin and secret (O9); the channel posts on the app's news (U9); the provider tests run against the app at a pinned commit (D14). It carries the provider part of `contracts/finals.md` as the app answers it today with fixtures from its tests, and **removes the stub's provisional platform base** (D7), a change to a published row that the review looks at; as the package is high (below), the removal is rated high with it. The #121 checklist (see Roadmap notes) is its acceptance list. Waits for the bot module. Risk: **high** (a secret; acting for a Discord user; a published row removed). *On main:* left, buildable now: the framework, the guard, the provider client and the per-event secret are built (#840), so "waits for the bot module" no longer holds. The acceptance list is the product owner's of 2026-11-28 (epic #161: the legacy command exactly, its tests ported as equivalence tests) with the switch runbook's item 1 (`modules/bot/README.md`); #121 is closed, so its checklist now lives there.
- **New 3 · `feat(hub)`: the hub tile and Discord sign-in through the platform.** The tile or link and the QR (U2); the platform route behind the tile that asks the event's connected app for the person's link (`POST /links` with the Discord user id, the name and the role ids, through the provider contract) and sends them there signed in, with the origin check and the plain "Finals is unavailable right now" state when the app cannot be reached (D18, E7); the privacy page's line (D16). It carries the contract's link-call part (the caller, the name, the role ids). Its screenshots are held against [sheet 18](track-finals/18-hub-tile-and-handoff.svg). No bot on this path. Waits for the hub's frame and for the connection setting of issue 1 (the order below). Risk: **high** (sign-in, a secret, acting for a user, personal data). *On main:* left. What it needs is on main except the sign-in: a row in the front door's list, the person's Discord id and name from `GET /internal/tenants/users/{user_id}`, an origin check and an unavailable state like the bot's; never admin from the hub (D18 C). It waits for #52 (the product owner's order, #1311), and for #52's guild scope or #763 for admin from the hub. The privacy line goes on today's static `/notify/privacy`.

The contract is not an issue of its own: AGENTS.md ships each contract change with the code that uses it, so issue 1 carries the parts it uses, issue 2 the provider part and the stub's removal, issue 3 the link call.

**Order sketch:** 1 → 2 when the bot's command framework exists, and 3 when the hub's frame exists (2 and 3 need nothing from each other; both read the connection setting that issue 1 adds). In parallel with 1: the lead agrees D9's reads and events with the app's author ([P4](track-finals/questions.md#p4-aligning-with-the-apps-author), a `Follow-up:`); 1 can start on the demo feed. The exit waits for 2, 3 and the app's additions.

*On main (#1310):* the bot's framework exists and the hub has its front door, so the sketch becomes: D19 first (it decides which issue holds the connection), then 1 and 2 in parallel, and 3 once #52 lands (the product owner's order, #1311). The exit still waits for the app's additions (D9).

## Proposed exit criteria
A season runs end to end on the app (the demo event points at a test instance of it), with one sign-up through the hub's link (the person arrives signed in from the platform and signs up on the app's page) and one through `/finals` on the new bot (its Register button, against the app as the provider), its bracket on a venue screen and the champion in Moments ([P3](track-finals/questions.md#p3-the-exit-criterion)). The CI demo runs the same screen and Moments path on the demo feed.

*On main (#1310):* the roadmap's exit for step 9 is narrower than this one: "a season runs end to end on the deployed app connected to the demo tenant, with one sign-up through the hub link and one through `/finals` in the new bot" (roadmap, step 9). Epic #161's acceptance adds the bracket on a venue screen and the champion in Moments, as here ([P3](track-finals/questions.md#p3-the-exit-criterion)). The hub link waits for #52, so the exit does too.

## Roadmap notes found
- **A general core for Tournament and Games** (0030): finals-core becomes the general engine for both later, as its own issue; the mini tourney stays on its current core until it chooses to move. *On main (#1310):* done: `@lanstage/tourney-core` 2.0.0 (#952, plan #681), with a THE FINALS preset; Tournament and Matches run on it.
- **Mini tournaments for any game in Tournament** (0030): a roadmap note for the Tournament module, apart from this track; Finals and Tournament stay apart, with no Tournament points for a champion. *On main (#1310):* [0031](../decisions/0031-mini-tournaments-after-v1-day-schedules.md) moves them after version 1.
- The Finals track's plan issue ("docs(briefs): Finals track: plan") does not exist yet, so nothing waits for it ([P6](track-finals/questions.md#p6-the-plan-issue)). *On main (#1310):* still none; #172 is closed with this pack.
- **For #121 (the bot module) and the switch to the new bot** (the checklist stays): step 6 puts `/finals` under its own flag (P8), and the switch happens once Finals' `/finals` runs on the new bot. So that the switch loses nothing players use today, the new bot module carries from the live command: one `/finals` with no subcommands and private replies; the status line; Register and a red Withdraw with a Yes / No check; the name dialog on a taken or unusable name; a link button, never a URL in the text; no mentions and only the provider's own links in any message built from Finals data; channel posts with no link that point to `/finals`; one provider client that alone knows the paths and auth, with a full base per provider, and turns transport failures and unknown errors into one "try again later"; the app as the provider (its base, bearer and public origin). The live cog's tests (the cases in `tests/bot/test_finals_cog.py`) are its checklist ([U17](track-finals/questions.md#u17-the-finals-command), [O9](track-finals/questions.md#o9-the-provider-switch)). *On main (#1310):* #121 is closed, and its framework half of this checklist is built and proved by `/trial` (#840). The behaviours of the command itself are now the product owner's acceptance in epic #161 and the switch runbook's item 1 (`modules/bot/README.md`, The switch). Since [0033](../decisions/0033-nothing-migrated-only-the-token-moves.md) only the token moves at the switch.
- The app and the core still hold three open bugs: a full solo `fourqc` season becomes `four` (a lookup by team count), foreign keys are not enforced, and the `eight` round 2 reshuffle is unbounded (the same three as in the legacy paragraph; `TEAMS_PER_SEASON` is dropped as the app's own, not product). They go to the app's author as a `Follow-up:`; a new finals-core release would carry the reshuffle's bound. Step 7's #129 lists the "format mix-up" regression test; it belongs to the app, not to Tournament or to this track. *On main (#1310):* the core's part is fixed in `@lanstage/tourney-core` (#952: the `fourqc` guess, the reshuffle's bound, `TEAMS_PER_SEASON` gone); the app's own lookup and its foreign keys stay the app's until it moves to the core.
- The legacy platform repo's written provider contract still says "not yet implemented" and names `/finals register` and `/finals cancel`; its off-LAN runbook still says a cancelled season is deleted. They belong to that repo (a `Follow-up:` for the lead), not to this pack.
- Superseded by 0030: 0027 leaves Finals as the Apps track's possible first app, and the first version of this pack kept that door open without an interface; 0030 makes Finals the level-3 pilot (#193), so the interface is the Apps track's, not this track's.
- **The screens' type for Finals:** the app's type is Bahnschrift, with Arial Narrow and Impact behind it; the screens (Linux, Chromium) may have none of the three. Shipping a licensed condensed italic face with the Finals look is for the session to decide ([L12](track-finals/questions.md#l12-the-finals-cards-look)).
- **New in the refresh (#1310), for the lead:** the switch runbook's item 1 still says the link "on the platform's own provider, signs in to the hub (finals.md)" (`modules/bot/README.md`, The switch), a provider 0030 removed; and the roadmap's step 9 still says it builds on the hub (step 11), which comes after it; its Starts after (#1311) names only #52, which is what the hub link needs.

## The question bank
All of them are in the [question bank](track-finals/questions.md): 82 in six themes, each with options and a recommendation; 47 are marked "Dropped (0030)", 31 are kept or reworded, 2 are new in the revision (D17, D18) and 2 new in the refresh (L13, D19). Of the 35 that stay, five are decided (P1, D15, L12, D18, and U17 since the pack), seven are answered in part by main or the roadmap (D7, D10, O4, O5, O9, P4, P5) and 23 are open. **Decide first:** D19 (where the connection lives), D17 (how the platform gets the app's news), D9 (what the app must expose), L13 (the fit and celebration rules in the app's look), P2 (the issue set).

*Plan (2026-12-30, #1720):* every question that stays now has a Status line, and two are new (L14, L15): 84 questions, 37 that stay, eight answered by the product owner, five decided before, 24 recommended and taken ([Every answer](#every-answer)).
