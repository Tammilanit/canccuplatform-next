# Roadmap

The plan from today to the full new platform: **a commercial-scale, polished and intuitive platform for events of any size**, much bigger, better and richer than the legacy system it grows from ([0020](decisions/0020-best-of-old-freely-new.md)), for the vision of [0022](decisions/0022-product-vision.md). There are no fixed dates; the steps go in the order of their dependencies ([0021](decisions/0021-no-fixed-dates.md)). This file is the plan; the decisions behind it are in [`decisions/`](decisions/README.md). Both live only here: when the plan changes, change this file in a PR.

## In short
- **The screen is the heart.** A "Pulse" screen at the venue, very visual, lively and always current: push-driven, composed of widgets, with Moments at the peaks and a QR handoff to phones. Discord is the second surface, and the hub (a PWA), on PC and phone, the third, in its own step, the phone App ([0022](decisions/0022-product-vision.md)).
- **The best of the old, freely new.** The legacy repos are a source of proven ideas, code and tests; for each feature we reuse, adapt, rebuild, drop or add something new, whichever makes the better product ([0020](decisions/0020-best-of-old-freely-new.md)).
- **Multi-tenant from day 1.** Many events, also simultaneous, on one shared stack ([0013](decisions/0013-multi-tenant-core.md)). The tenancy foundation comes before the module contracts.
- **Infrastructure first**, then modules one at a time. While `platform.version` is `dev` and no tenant is live, the shared VM follows main, so the pieces are joined every day, not at the end.
- **Dependencies set the order; no dates are fixed** ([0021](decisions/0021-no-fixed-dates.md)). An event that runs on the platform pins a tested release.
- Each step is an epic in this repo with a "Planned" checklist of its issues. From step 3 on, like every parallel track, it starts with a research pack, an extensive brainstorming session with the product owner over as many rounds as it takes, and a plan the product owner accepts before any build ([0023](decisions/0023-step-design-briefs.md), [0026](decisions/0026-briefs-are-research-packs.md), [`briefs/`](briefs/README.md)); it runs in work packages and ends with a health pass and a checkpoint ◆ ([0019](decisions/0019-work-packages.md); AGENTS.md, How work flows).

## Goals and non-goals
- **Who:** organisers of recurring LAN events at one venue (several events a year), the venue's staff, and attendees; it scales to a large event of about 1,000–2,000 attendees. Free and self-hosted (AGPL), no payments ([0022](decisions/0022-product-vision.md)).
- **Goals:** run any event from one profile (configuration, not code); work at both ends, from a handful of friends to a large event with several screens; fewer manual steps on the day; keep what worked (pizza end to end, the tournament flow after its fixes, easy setup, a screen anyone can open).
- **Multi-tenant from day 1:** many events, also simultaneous, on one shared stack. Adding an event or a hostname adds rows; it needs no deploy and no restart.
- **Non-goals for this round:** payments, public results, a hot standby.
- **Not planned** ([0022](decisions/0022-product-vision.md)): an auto recap reel, an offline-first player, a game-server registry, a service-order engine (the pizza flow is ported as it is), a help desk, a cheer meter, a venue edge box.
- **Users:** the organizer (runs the event and admin), the attendees and players (follow the event, register, play, see scores), the venue crew (screens, network, hardware), and the superadmin who operates the shared stack for several organizers.

## How the system fits together
- **The platform runs on a hosted VM away from the venue**, not on a venue host ([0011](decisions/0011-hosting-on-remote-vm.md)). One VM runs one shared stack: one container per module, one Postgres, one Valkey and one edge Caddy. Every event is a tenant in it.
- **Attendees and the projector PC reach the VM over the internet** through the venue's uplink. The VM sees the whole venue as one public address, so **HTTPS with a real domain is required** for every page and for sign-in. Events at the same venue share that address, so the per-venue check for screens is in the app, not the firewall ([0013](decisions/0013-multi-tenant-core.md), item 33).
- **The venue uplink is a dependency.** When it drops, screens keep showing their last state and assets, and admin shows them as offline.
- **The projector is a venue PC** running a full-screen browser on `/screen` and sending picture and sound over HDMI. The VM serves web pages only and never drives a display.
- **The fallback laptop is the only on-site copy:** the event repo, images downloaded in advance, the separately kept secrets key and `deploy/.env`, and a restore of the latest backup, started with one command.
- **Modules talk through their API and the bus.** Example: Pizza publishes `pizza.order.placed`, Moments ranks it against other moments, Screen shows it and Voices can speak it. Nothing polls.

<a id="order-and-dates"></a>
## Order
- **Steps follow their dependencies,** not a strict one-after-another rule. An issue starts when the issues it is blocked by are closed, so issues from different steps can run at once. The tracker's blocked-by links are the source for the order; this file names them.
- **The tracker:** each step is an epic in the milestone of its number and name, `1 Skeleton` to `15 Dress rehearsal and switch` (milestones have no due dates); its epic closes when its children close. Step 2 is one milestone, `2 Contracts`, with the epics #36, #46 and #47. Go public's issues are in `Parallel tracks: Go public`; `Parallel tracks` keeps the Apps track (#193) and the issues of the tracks that became steps or are done.
- **Steps 7 and 8 close together** (the product owner, 2026-12-19): both are built and meet on the same hub pages and screens (Tournament's game links, the screens' hot game), so one deep review, one product review, one follow-up package, one playthrough and one gate ◆ cover both.
- **Step 10 runs before step 9** (the product owner, 2026-12-19): most of Admin operations needs nothing from outside, while Finals cannot start without sign-in.
- **Step 9 waits for Go public's sign-in (#52):** Finals signs its players in through the platform and hands them the app from the signed-in hub, and both need the central sign-in host.
- **Step 0's product-owner tasks** (#43, #44, #45) run alongside and block only the issues that name them: #43 (domain) blocks #5 and #51; #45 (backup target) blocks #55. #44 (test Discord) is done; it blocked #10 and #52.
- **The parallel track:** Go public (epic #166) is the only one; it starts when the domain (#43) and the backup target (#45) exist, and should start soon (see [Parallel tracks](#parallel-tracks)). Like a step, it builds only once its own plan is accepted ([0026](decisions/0026-briefs-are-research-packs.md)). The phone App's first part (step 11: the menu, Schedule, Now, alerts and the app) is built before Go public; the rest of step 11 starts after Go public's HTTPS and sign-in (#51, #52), and its privacy center lands before the dress rehearsal (step 15). The Themes track (#785) is done.
- **No fixed dates:** no freeze and no target date ([0021](decisions/0021-no-fixed-dates.md)). Work goes as fast as it goes; a release freeze before an event, if ever wanted, is decided then in its own record.

## How the roadmap changes
The roadmap changes as we learn ([0019](decisions/0019-work-packages.md)).
- **Roadmap notes:** whoever finds something that changes the plan (a worker, planner or reviewer) writes a `Roadmap note:` line in the PR; work that fits the plan as it is goes in a `Follow-up:` line. Nobody splits an issue or creates one for them.
- **The lead's triage:** the lead sorts each note into this step, a later step, or a roadmap change for the maintainer.
- **The review at each checkpoint ◆:** the maintainer sees the demo and the step summary (packages, risk classes, spend, roadmap notes, and the step's PRs that changed `contracts/`, reviewed together, [0024](decisions/0024-additive-contract-docs-normal-risk.md)); this file is updated in a PR, and the maintainer says go before the next step starts.
- **Change log:** every change to this file adds a dated line below, newest first: `- YYYY-MM-DD: <what changed> (<issue or PR>)`.

### Change log
- 2026-12-24: step 11's first part (one menu, Schedule, Now, alerts and the app; #1555–#1559) is built before Go public, as the product owner answered its questions; signing in, joining, the privacy page, Play's names and reactions stay after it, and real phones get alerts and the installed app once there is https (#51); the step's exit criteria are set; the other steps' order is unchanged (#1560).
- 2026-12-22: step 12 becomes Living screens and live data, as the product owner answered its questions: no separate LAN display page, one living layout in place of Pulse and Dashboard, and six packages; its goal, "In it" and exit follow the plan in its brief; the old heading's link still works (#1499).
- 2026-12-19: Not scheduled yet names the Info screens edition, LANstage's general modules as an info screen system for any venue or organisation, as a later possible stage: what it reuses, what it would need, its name, and how it starts and keeps the door open until then (#1319).
- 2026-12-19: the product is LANstage: step 15's switch renames this repo `lanstage`, not `canccuplatform` ([0035](decisions/0035-the-product-is-lanstage.md), amending 0017's repo name; #1316).
- 2026-12-19: where steps 7–15 stand after Games, and the product owner's order of 2026-12-19: steps 7 and 8 close together (step 8 is built, #1261–#1267); step 10 runs before step 9, which waits for Go public's sign-in (#52); step 10 lists its issues, its next event and venues are built in Go public (#1305, #1306); step 12 keeps what the screen work of steps 3–8 left; step 14 drops the theme and keeps only Renovate or Dependabot of its auditing, since the audit jobs run weekly; step 7's casual rosters wait under Not scheduled yet; the tracker names the milestones as they are; Go public says what blocks it and what it unblocks (#1307).
- 2026-12-17: the product owner's new order: the parallel tracks Games, Finals, the phone App and Cast become steps 8, 9, 11 and 13, and Games comes before Admin operations; Admin operations, Feeds and LAN display, Hardening and Dress rehearsal and switch become steps 10, 12, 14 and 15, their briefs renamed to match; the phone App starts after Go public's HTTPS and sign-in (#51, #52); Go public (#166) is the only parallel track; the Themes track (#785) is done (#1259).
- 2026-12-09: nothing is migrated, the legacy bot's data included; only its token moves at the switch: step 6 loses the bot data migration and its exit criterion, step 15's cutover moves only the token, OC6 is dropped ([0033](decisions/0033-nothing-migrated-only-the-token-moves.md), superseding 0004; #1071).
- 2026-11-27: the Themes track: five new preset themes (Esports, Synthwave, Arcade, Cozy LAN, Daylight) on the theme studio, designed first in a script-built pack for the PO; its plan and pack stand in for the track's brief (#785).
- 2026-11-21: the In short section names the hub (a PWA) on PC and phone, not a phone hub, matching the App track's goal and 0032's Known limits ([0032](decisions/0032-hub-equal-on-pc-and-phone.md), #713).
- 2026-11-21: the hub and every attendee page are equal on PC and phone: the App track's goal and its Play item name the PC beside the phone, and alerts reach either device by app push or browser notification ([0032](decisions/0032-hub-equal-on-pc-and-phone.md), #707).
- 2026-11-21: mini tournaments for any game wait until after version 1: step 7 keeps the official tournament on the fully general core, its exit loses the mini tournament, the Games track loses each game's competition rules, and both move to Not scheduled yet; THE FINALS mini tourney is still integrated from day 1 (the Finals track is unchanged) ([0031](decisions/0031-mini-tournaments-after-v1-day-schedules.md), #695).
- 2026-11-20: Finals is integrated as it is: the Finals track becomes the integration of the one deployed app as an external app (sign-in, `/finals`, screen cards that keep the mini tourney's own graphics and theming, Moments, a hub link), the Apps track's pilot, hosted wherever the event's host chooses and connected per event; the generalised tourney core runs every competition in Tournament, so step 7 gains mini tournaments for any game; the Games track drops rosters and rounds and gains each game's competition rules ([0030](decisions/0030-finals-integrated-one-tourney-core.md), #680).
- 2026-11-14: the checkpoint's step summary lists the step's PRs that changed `contracts/`, most of them package PRs now ([0029](decisions/0029-additive-contracts-ship-with-consumers.md), #502).
- 2026-11-14: an additive contract change ships in the package PR with the code that uses it; only a breaking change is still its own PR, merged first ([0029](decisions/0029-additive-contracts-ship-with-consumers.md), #462).
- 2026-11-08: a step brief becomes a research pack (every key screen mocked up, a full question bank) for an extensive brainstorming session over as many rounds as it takes; the lead then writes the plan into the brief, the product owner accepts it before any build, and its plan issue gates the step's other issues; this holds for every step from step 3 on and every parallel track ([0026](decisions/0026-briefs-are-research-packs.md), #175).
- 2026-11-08: the product owner's decisions of 2026-11-07: step 3 builds the new `theming`, `agenda` and `notify` modules, each its own container; the bot only reports activity counts and the games module detects surges; rosters and rounds for casual play belong to the Games track; the App track (#160) and Finals track (#161) epics are listed; the dress rehearsal of step 15 is mainly the product owner testing the whole system at home; the App track's privacy rules gain the 12-month anonymisation and joining by the venue or the event's own link; overrides are `moments.*` (#162, #156).
- 2026-11-07: the Games track splits into a Finals track (the `finals` module, on the shared tourney core) and a Games track (the generic `games` module); the mini tourney's author gave the OK to reuse the ISC code, so the notes waiting for it are removed ([0025](decisions/0025-finals-and-games-modules.md), #148).
- 2026-11-07: a contract doc that only adds is normal risk, and the checkpoint's step summary lists the step's contract PRs for the maintainer to review together ([0024](decisions/0024-additive-contract-docs-normal-risk.md), #136).
- 2026-11-06: every step from step 3 on starts with a design brief (`docs/briefs/`) and a brainstorming round with the product owner, and its other issues wait for the brief; issues gain a Room to design section ([0023](decisions/0023-step-design-briefs.md), #130).
- 2026-11-06: the product vision recorded ([0022](decisions/0022-product-vision.md)): who it is for, Pulse and push in step 3, Moments at the peaks and one announce action in step 4, the core features in their steps, the App parallel track for the phone hub, the backlog under Not scheduled yet, and what is not planned (#102).
- 2026-11-06: the reuse table (Building on the legacy) updated from the legacy inventory summary, with the main features of every legacy repo, the new features and six flagged changes of order and dependencies, OC1, OC2, OC4, OC6, OC7 and OC8 (#76).
- 2026-11-06: the ambition restated: a commercial-scale platform that takes the best of the legacy and is free to build anew ([0020](decisions/0020-best-of-old-freely-new.md)); no freeze and no target dates, step 15 becomes "Dress rehearsal and switch" ([0021](decisions/0021-no-fixed-dates.md)) (#99).
- 2026-11-06: steps run in work packages and end with a health pass and a checkpoint ◆; this section added ([0019](decisions/0019-work-packages.md), #99).

## Steps

### 0. Prep
- **Goal:** everything the first steps need from outside the code.
- **In it:**
  - done: the GitHub organization with this public repo and a private event repo; code surveys of the legacy repos and the reuse plan (see Building on the legacy below); the hosted VM with Tailscale and a firewall; parallel workers, one worktree per issue; a test Discord server and a dev bot with its own Discord app (#44);
  - open: the platform domain and a DNS API token for DNS-01 certificates (#43, blocks #5 and #51); a backup target off the VM (#45, blocks #55);
  - done 2026-11-07: the mini tourney's author gave the OK to reuse the ISC-licensed code in the `finals` module and the shared tourney core ([0025](decisions/0025-finals-and-games-modules.md)).
- **Exit criteria:** workers run in parallel in one repo; the VM is reachable; the test Discord server and dev bot exist; the domain decision is made.
- **Issues:** product-owner tasks #43, #44, #45 (each in the milestone of the step it blocks; see Order and dates).

### 1. Skeleton
- **Goal:** infrastructure first: a stack that starts, deploys itself and has an admin page.
- **In it:** the monorepo; Compose with Postgres, Valkey and Caddy; kit-ts and kit-py; ui; CI with branch rules and the merge queue; the admin API and profile contract; admin settings, health view and profile save and load; setup (install, boot survival, firewall, the demo event); demo-stack CI with screenshots and image builds; Discord sign-in, first-run code and rights; auto-deploy of main to the VM.
  - #12 is re-scoped for the shared stack: the firewall covers IPv6 and port 443 and can later open 80/443 to everyone; `new-event` becomes "seed the demo tenant" once the tenants module exists (tenants themselves are rows created through the tenants module).
  - #5 changes: the VM is remote, so sign-in needs HTTPS on a real hostname. The old check "does Discord accept plain http to a LAN IP" and the venue router's DNS-rebinding check no longer apply. #5 and #10 build sign-in so that it fits the central sign-in host of step 2b ([0013](decisions/0013-multi-tenant-core.md), item 10) instead of being redone there.
  - #14 changes: auto-deploy holds while any tenant is live, except hotfixes ([0013](decisions/0013-multi-tenant-core.md), item 22).
- **Exit criteria:** change a setting on the VM and see a test module's health. Signing in over HTTPS is an exit criterion of step 2b, because it needs the domain, the edge Caddy and the central sign-in host.
- **Issues:** epic #15. Closed: #2, #3, #4, #6, #7, #8, #9, #11. Open: #12 and #13 (ready); #10 (blocked by #48); #5 (blocked by #10 and #43); #14 (blocked by #12). Also in the milestone, closed: #39 (the review gate, merged as #40) and #44.

### 2. Event catalog and contracts
The contracts step. Its dependencies: the tenants contract (#48) waits for the legacy inventory (#46); the event catalog (#34) waits for #48; the screen contract (#35) waits for #34, #48 and the theming contract (#54). Both contracts must be tenant-aware.

#### 2a. Legacy inventory
- **Goal:** know exactly what the legacy offers to build on, confirmed by the product owner, before tenancy and contracts are designed.
- **In it:** one inventory per legacy repo (they can run in parallel), then a summary. For each repo: features, data model (what is per event and what is global), bus events and APIs, external integrations (Discord, feeds, devices), config and env, tests, size, event-specific content, the target module and step, and what is dropped.
- **Exit criteria:** the scrubbed per-repo inventories and the summary `docs/legacy-inventory/README.md` are merged, each confirmed by the product owner; the summary updates the reuse plan below; event-specific findings are in the event repo.
- **Issues:** epic #46: per-repo inventories #68–#75 (no blockers, can run in parallel), then the summary #76 (blocked by #68–#75).

#### 2b. Tenancy foundation
- **Goal:** every later module is tenant-aware from its first line ([0013](decisions/0013-multi-tenant-core.md)).
- **In it**, each its own child issue; the blocked-by links set the order (#49, #53 and #54 wait for #48; #50 for #48 and #49; #51 for #50 and #43; #52 for #50 and #51 (and #44, done); #55 for #50 and #45; #56 for #49 and #50):
  1. the tenants contract (first, #48): registry, hostnames, admins and roles, settings, feature flags, lifecycle, audit log, and `tenant` in the bus envelope; venues as global rows owned by the tenants module and managed by the superadmin (name, IPv4 and IPv6 addresses; the devices at a venue belong to Screen, step 3), each event pointing to a venue (several events can share one, also at once), the per-tenant info-page mode (public, venue-only, sign-in) and the audited emergency switch for the venue IP check ([0013](decisions/0013-multi-tenant-core.md), items 33–34);
  2. kit tenancy (#49): tenant context, row-level security helpers, scoped Valkey keys, streams and files, a migration lint and leak-test helpers; it implements the carve-outs of [0013](decisions/0013-multi-tenant-core.md) items 2 and 6 (platform hostnames, health endpoints and the IP-mode demo stack outside tenant resolution; global tables on the lint's allow-list);
  3. the tenants module (#50);
  4. the edge Caddy with a wildcard certificate (DNS-01) and on-demand TLS behind an `ask` endpoint (#51);
  5. the central sign-in host (#52);
  6. bot connections in the bot contract (shared bot and own tokens, #53);
  7. the theming contract (#54);
  8. backups off the VM (#55).

  Then the admin module's single-event tables are reworked for tenants (#56).
- **Exit criteria:** a user signs in with Discord over HTTPS through the central sign-in host; two demo tenants run on one stack, each on its own hostname over HTTPS, both pointing to one demo venue; CI proves no data crosses between them (RLS lint and leak tests); a backup lands off the VM.
- **Issues:** epic #47, children #48–#56 with the blocked-by links above.

#### 2c. Event catalog and screen contract
- **Goal:** the events modules exchange, named and outlined before the module work starts.
- **In it:** event names and payload outlines for pizza, tournament, bot and screen overrides (#34); the screen module API and events (#35), with device tokens, the venue IP check, devices (global rows with their current tenant) and per-tenant zones and assignments, layouts as data and pinned bundles; it uses the theming contract from 2b item 7. #34 settled that screen overrides are `moments.override.*` events, since Moments ranks them ([0010](decisions/0010-scope.md), [events.md](../contracts/events.md#screen-overrides)), so step 4 needs no breaking rename. Each other module's full contract is written from the real legacy API and travels in the package PR whose code first uses it ([0029](decisions/0029-additive-contracts-ship-with-consumers.md)).
- **Exit criteria:** catalog and screen contract merged, both tenant-aware.
- **Issues:** epic #36: #34 (blocked by #48), then #35 (blocked by #34, #48 and #54).

<a id="3-screen-core-incl-pptx"></a>
### 3. Screen core and Pulse, incl. PPTX
- **Goal:** the projector PC plays a Pulse screen from the VM, always current by push, and an event can run several screens.
- **In it:** a signage system built on the best of the canccusignage core: scheduler and windows, playlists, playback timing and bookmarks, validators, duration parsers, the asset pipeline with PowerPoint rendering as a separate render-job container, the kiosk player and a new Postgres schema. Rewritten: the screen page and snapshot serving, persistence, the admin UI (its view-models kept). Screens cache their last state and assets (they are not an offline-first player, [0022](decisions/0022-product-vision.md)). The ticker is manual ([0018](decisions/0018-ticker-manual.md)): set from admin or the bot, and Screen owns its scheduled windows (taken from the bot's ticker schedule into the scheduler windows) and keeps them across restarts. Feeds are wired later (step 12).
  - **Pulse** ([0022](decisions/0022-product-vision.md)): the Main screen is very visual, lively, coherent and always current. It is composed of widgets placed by layouts as data, and its state is pushed to every screen (polling only as a fallback). A QR code on the screen hands off to phones (the phone App, step 11).
  - **Three new modules, each its own container,** built alongside Screen from the contracts of step 2: `theming`, `agenda` and `notify`.
  - **The brand kit:** each event's look, in the `theming` module ([contracts/theming.md](../contracts/theming.md)), with a simple mode and an advanced (CSS) mode.
  - **The run-of-show:** its own `agenda` module ([contracts/agenda.md](../contracts/agenda.md)), editable live while the event runs; it drives the scheduler windows.
  - **Notify:** its own `notify` module ([contracts/notify.md](../contracts/notify.md)): the topic registry, Web Push, the delivery rules and check-in by the rotating QR, which the screen's `checkin_qr` widget shows. The hub's pages on top of it are the phone App's (step 11).
  - **Devices**, owned by Screen: a global device row holds only its name, a hash of its device token, its venue id (the venue is read through the tenants API) and its current tenant. A device serves one tenant at a time: only the superadmin (who manages venues) sets its current tenant (audited), and a tenant's zone assignment is valid only while that matches. Two simultaneous events at one venue use different devices. Zone assignment and health are per tenant (`tenant_id`, RLS). Paired once, with a revocable device token; a screen is served only with **both** its token and a request from its event's venue IP (the IP alone is never enough), unless the tenant's audited emergency switch has turned the IP check off.
  - **Zones** per event (for example main hall, café, stage), each with its own layout, playlist and schedule; devices are assigned to zones per event and reassigned for the next event.
  - Push to all zones or one zone, and mirror one zone onto others.
  - Device health in admin: online, last seen, now playing.
- **Exit criteria:** the projector PC plays a Pulse screen from the VM over HTTPS, including a PPTX deck, and keeps showing it when the uplink is cut; a run-of-show change in admin reaches it by push, with no reload; a second device in another zone plays its own playlist; a device with a valid token outside the venue IP is refused; a device whose current tenant is another event is refused; admin shows both devices' health.
- **Issues:** epic #57; children are written when the step starts, after #35.

### 4. Moments
- **Goal:** one queue decides what the screens show and play, and when: the Moments at the peaks of the event ([0022](decisions/0022-product-vision.md)).
- **In it:** one module that decides what plays, built on the legacy directive ranking and sound engine: takeovers, blocks, overlays and the sound budget. Moments runs on the server, so every screen gets the same thing and a reload loses nothing.
  - **One announce action:** an announcement from admin or the bot reaches the screen (a Moments takeover), Discord and the ticker at once. It grows from today's announce command; the Discord side lands in step 6.
- **Exit criteria:** a test event takes over the screen and plays sound within the budget.
- **Issues:** epic #58.

### 5. Pizza
- **Goal:** players order food and the crew hands it out, end to end; the first proof of building on the legacy.
- **In it:** the ordering flow, ported as it is (no general service-order engine, [0022](decisions/0022-product-vision.md)), built on the legacy pizza router and its tests; events `pizza.order.*`; a transaction for claims; a scheduler for reminders.
- **Exit criteria:** an order runs end to end and shows on the screen.
- **Issues:** epic #59.

### 6. Bot
- **Goal:** the Discord side of the platform comes from the new bot.
- **In it:** a bot built on the best of canccubot: storage on Postgres, presence, voice, game and stats; polls dropped. One bot module with a pool of clients: the shared platform bot, or a tenant's own token. Slash commands registered per guild from feature flags. Events, and role-to-rights sync. Its contract travels in the package PR whose code first uses it ([0029](decisions/0029-additive-contracts-ship-with-consumers.md)). Easy Discord guild setup: an organiser binds a guild to an event in a few guided steps. The Discord side of the one announce action (step 4). The ticker commands (`/ticker set`, `stop`, `status` and `/ticker schedule add`, `list`, `remove`) stay and publish to Screen ([0018](decisions/0018-ticker-manual.md)). The bot only reports activity counts (`bot.activities.counted`); the games module matches them to its catalogue and detects surges, which drive the hot-game banner ([contracts/games.md](../contracts/games.md#surges)).
  - No legacy bot data is migrated ([0033](decisions/0033-nothing-migrated-only-the-token-moves.md)): at the switch only the legacy bot's token moves, entered once on the Discord page, and the module refuses a token another bot still runs on (the one-token rule).
- **Exit criteria:** dashboard data and rights come from the new bot on the test server.
- **Issues:** epic #60.

### 7. Tournament
- **Goal:** players register, play and follow a tournament on the platform.
- **In it:** the event's official tournament, on the one tourney core ([0030](decisions/0030-finals-integrated-one-tourney-core.md)); mini tournaments for any game wait until after version 1 ([0031](decisions/0031-mini-tournaments-after-v1-day-schedules.md)):
  - the official tournament, ported and polished ([0022](decisions/0022-product-vision.md)): sessions across games, season points and the final; check-in, no-shows, result corrections with an audit trail, seeding; scoring, leaderboard and final, built on the signup site's code; registration lives inside the module; the bot's voice-channel handshake goes through events; concurrency with row locks (`SELECT … FOR UPDATE`);
  - the core: the tourney core 2.0.0 (today's finals-core), built as the fully general engine so mini tournaments are cheap to add later (team size, teams per match, formats and scoring tables as parameters), with THE FINALS as one preset whose behaviour equivalence tests keep unchanged; a small public library with no storage and no UI, its licence (ISC) and its author's attribution, taken as a dependency pinned to a release ([0025](decisions/0025-finals-and-games-modules.md)). Its design is its own issue.
  - The Finals app is not part of it: it is step 9's (Finals), and a Finals champion adds no Tournament points.
  - Not in it: the rosters and rounds for casual play. [0030](decisions/0030-finals-integrated-one-tourney-core.md) moved them from Games to Tournament without a step, [0031](decisions/0031-mini-tournaments-after-v1-day-schedules.md) left them where the roadmap puts them, and step 7's plan has them wait with the mini tournaments; they are the casual sessions in Tournament under Not scheduled yet.
- **Exit criteria:** a test tournament runs end to end; it is run in the close it shares with step 8 (see Order).
- **Issues:** epic #61.

### 8. Games
- **Goal:** the games people play at an event: what is being played now, what is hot, and who to play with.
- **In it:** the generic `games` module: the game catalogue, activity matching and surges ([contracts/games.md](../contracts/games.md)), favourites with a notification when many play one; later LFG (Not scheduled yet). Each game's competition rules wait with the mini tournaments that read them (Not scheduled yet, [0031](decisions/0031-mini-tournaments-after-v1-day-schedules.md)), unless step 7's research pack shows the official cup needs them. Competitions are not here: rosters, rounds and brackets for any game live in Tournament (step 7, [0030](decisions/0030-finals-integrated-one-tourney-core.md)).
- **Builds on:** the bot's presence data (the who-plays-what API, [contracts/bot.md](../contracts/bot.md)), Notify for the surge notifications, and the screen's hot-game widget; no mini-tourney code.
- **Exit criteria:** an activity on the test server is matched to a game in the demo tenant's catalogue, and a surge reaches the screen and the hub.
- **Where it stands:** built; its exit is run in the close it shares with step 7 (see Order).
- **Issues:** epic #66, re-scoped to this step (Finals, step 9, has its own epic, #161): #1261–#1267, all merged. Its plan was accepted in PR #1080 ([brief](briefs/track-games.md)).

### 9. Finals
- **Goal:** THE FINALS mini tourney, made for one game (THE FINALS), joins the platform as it is: its one deployed instance serves our own LAN events and the seasons between them; any event that wants Finals hosts the app where it likes and connects it ([0030](decisions/0030-finals-integrated-one-tourney-core.md)).
- **In it:** the integration of the deployed app as an external app: Discord sign-in through the platform; `/finals` in the new bot through the provider contract ([contracts/finals.md](../contracts/finals.md)); its bracket and champions as screen cards and Moments, which keep the mini tourney's graphics and theming and use THE FINALS' game-specific elements instead of being redrawn in the platform's screen theme; a link or a tile in the hub that hands the signed-in attendee the app's own sign-in link through the provider contract (`/finals` stays the second way in). The app's look, feel and features stay; it is an optional add-on, not rebuilt as a platform module. Hosting is the host's choice: elsewhere, or beside the platform as a container on the same host; we host it only for our own events. An event admin sets the app's address and its secret (the provider contract's bearer secret, encrypted, write-only, never in a reply or a log); no app set means Finals is off for that event. A Finals champion adds no Tournament points.
- **Starts after:** step 10, and Go public's central sign-in host (#52), which its sign-in and the hub link need (see Order).
- **Builds on:** the Apps track's level 3, external apps, whose pilot this is (#193); sign-in and rights (#52); the new bot (step 6); Moments (step 4) and the screen; the hub (step 11). The app keeps its own data with no data sync, and moves to the general version of the tourney core (step 7) only when it chooses. The same connection serves the app elsewhere (level 3) and beside the platform (level 4, an installed container), from the same codebase.
- **Exit criteria:** a season runs end to end on the deployed app connected to the demo tenant, with one sign-up through the hub link and one through `/finals` in the new bot.
- **Issues:** epic #161; its children are written when the step starts, from its research pack (#172).

### 10. Admin operations
- **Goal:** the crew sees problems and fixes them from admin, and the next event starts from the last one.
- **In it:** operations built on the best of canccumanager: debounce, alerts as events consumed by the bot, ack and mute, restart policy. The executor is designed new.
  - Event series, with clone-the-last-event, and a venue profile built on the venues of the tenants contract (2b item 1) ([0022](decisions/0022-product-vision.md)): built in Go public (#1305, #1306), whose sign-in and users (#52, #150) they wait on.
  - People with presence, check-in and one-tap roles (#749) is in this step but waits on Go public too (see [Parallel tracks](#parallel-tracks)).
- **Runs:** next, after the joint close of steps 7 and 8, before step 9 (see Order).
- **Exit criteria:** an alert reaches Discord and can be acked.
- **Issues:** epic #62: #1301–#1304, #744 and #749. The next event and venues (#1305, #1306) are in Go public. Its plan was accepted in PR #1081 ([brief](briefs/step-10-admin-operations.md)).

### 11. Phone App
- **Goal:** attendees follow the event on their phone or PC, equally ([0032](decisions/0032-hub-equal-on-pc-and-phone.md)), and organisers reach admin safely from anywhere ([0022](decisions/0022-product-vision.md)).
- **Starts after:** its first part needs nothing from Go public and is built **before** it ([plan](briefs/track-app.md#plan), #1560): one menu on every attendee page, Schedule with following any number of items, Now, alerts and the app on the phone (#1555–#1559). Browsers allow push and installing only on https or `localhost`, so real phones get alerts and the installed app once the event has an https address (#51). Signing in inside the app, joining, the privacy page, Play's names and reactions stay after Go public's HTTPS and sign-in (#51, #52).
- **In it**, in this order:
  1. the hub shell: a PWA only (no store app), reached from the Pulse screen's QR handoff;
  2. notifications on the `notify` module built in step 3: event-wide notifications for guests, without signing in;
  3. the signed-in hub: every account is a Discord account, and a person becomes an attendee only at the venue or through the event's own link or QR code ([contracts/tenants.md](../contracts/tenants.md#joining-the-event)); event admin reachable from the internet with sign-in, with a "venue or Tailscale only" switch that is off by default (`admin_access`, [tenants.md](../contracts/tenants.md#admin-access); [0022](decisions/0022-product-vision.md), amended 2026-11-23); the superadmin over Tailscale only;
  4. Play: the player's side of the event on the phone and the PC;
  5. the privacy center, before the dress rehearsal (step 15): each module's export and delete ([contracts/README.md](../contracts/README.md#privacy-export-and-delete)); raw presence data is deleted 30 days after an event is archived, and its other personal data is anonymised 12 months after;
  6. memories, opt-in.
- **Rules:** no CDN proxy at the start; the hub opens to the public only after a go-public checklist.
- **Exit criteria** ([P8](briefs/track-app/questions.md#p8-the-tracks-exit-criteria-the-roadmap-says-set-when-the-track-is-planned)): on the demo stack, a guest scans the screen's code, sees now and next, turns on alerts on a phone or a PC browser and gets a delay's alert within 10 s; a member joins with the link, follows an item, checks in and gets an urgent push during quiet hours; export and delete work across every module the demo runs; the 2,000-subscription fan-out passes; every hub page has its shots at 390 and 1280 px. The first part is done with the first of these.
- **Issues:** epic #160. The first part: #1555 one menu everywhere, then #1556 Schedule and following, then #1557 Now and #1558 alerts, then #1559 the app on the phone. Its plan is in the [brief](briefs/track-app.md#plan); the later parts' issues are written after Go public's sign-in.

<a id="12-feeds-and-lan-display"></a>
### 12. Living screens and live data
- **Goal:** the screens are alive: every live box follows its news within about a second, honestly, and one living layout changes its shape with what is going on.
- **In it:** what the screen work of steps 3–8 left, as the step's plan sets it ([brief](briefs/step-12-feeds-lan-display.md#plan), the product owner's answers of 2026-12-22). There is no separate LAN display page: "LAN display is whatever is displayed on the screen". Six packages:
  1. numbers you can trust: "as of" on late numbers, a Discord outage never counted as zero, a rush or a record, each feed's lag in `/health`, a demo feed of bot and tournament events (#1493);
  2. names on Playing now, on by default, from the bot's reads, and on the hub's game pages (#1494);
  3. the tournament's last gaps: heats' progress, the next game's art and teams left, quiet corrections, struck-through sessions, a box tied to one tournament (#1495);
  4. one living layout in place of Pulse and Dashboard, whose shape follows the evening (one big thing, busy, six boxes, quiet, and the same on a TV on its side), changing at most once in 10 minutes; the crew can hold any shape (#1496, plan first);
  5. busy marks and milestones: BUSY on a full voice room, "+12 in 10 min" on Right now, milestones for people in voice and for one game's players (#1497);
  6. why is this box empty?: a short Live data list in Screen studio and a preview with sample data (#1498, after its drawing).
- **Exit criteria:** on the demo stack each live box follows its news within about a second; the living layout reaches every shape, landscape and portrait, and back; the real counts are right on the test server.
- **Issues:** epic #63; the plan is #1499.

### 13. Cast
- **Goal:** anyone at the venue casts their screen to the projector.
- **In it:** its own container (MediaMTX over WebRTC), a cast page and hooks.
- **Open:** casting was designed for a VM on the venue LAN. With the VM remote, the stream crosses the uplink twice; latency and bandwidth must be measured before the design is fixed.
- **Not planned:** a venue edge box ([0022](decisions/0022-product-vision.md)), so the design must work with the VM remote.
- **Exit criteria:** a cast from a venue PC reaches the projector with acceptable delay.
- **Issues:** epic #67.

### 14. Hardening
- **Goal:** the platform survives the event and can be recovered from cold.
- **In it:**
  - backup and restore, the fallback laptop, an outside watchdog with a heartbeat;
  - an install kit, pre-flight checks before an event, and release channels to pin from ([0022](decisions/0022-product-vision.md));
  - the admin simplification pass and Finnish as the first language pack (the themes are the done Themes track's);
  - the reviewer moves to its own OS user that alone holds its token, a privileged-setup task ([0014](decisions/0014-independent-review.md), Known limits);
  - dependency auditing ([0015](decisions/0015-dependency-auditing.md)): `npm audit` and `pip-audit` already run every week (the `audit` job of the weekly workflow, [docs/ci.md](ci.md#weekly)); what is left is Renovate (or Dependabot) for images and dependencies.
- **Exit criteria:** a restore onto the fallback laptop works from cold and secrets decrypt after the restore; the audit jobs run in CI and update PRs arrive.
- **Issues:** epic #64.

### 15. Dress rehearsal and switch
- **Goal:** an event runs on a pinned, tested release, and the legacy system is retired.
- **In it:**
  - the event pins a tested release ([0021](decisions/0021-no-fixed-dates.md): no freeze date; a release freeze, if wanted, is decided in its own record);
  - a dress rehearsal on the VM: mainly the product owner testing the whole system at home, including a restore onto the fallback laptop; the phone App's privacy center (step 11) is in place before it;
  - the legacy bot is cut over: it is stopped, and its token is entered once as its event's own application; nothing else moves (the bot module's README, The switch; [0033](decisions/0033-nothing-migrated-only-the-token-moves.md), [0013](decisions/0013-multi-tenant-core.md), Consequences);
  - the switch: the old repos are renamed `-legacy` and archived; this repo takes the name `lanstage`, the product's name ([0035](decisions/0035-the-product-is-lanstage.md)).
- **Exit criteria:** the dress rehearsal passed; the legacy bot's token moved at the switch; the event repo pins a tested release.
- **Issues:** epic #65.

## Parallel tracks
Go public (epic #166) is the only parallel track: it opens the platform to the internet before the first real event, beside the steps ([0027](decisions/0027-product-decisions-2026-11-07-08.md)). It starts when the domain (#43) and the backup target (#45) exist, and the lead lists its section when its epic is planned.
- **What blocks it today:** the product owner's two tasks, the platform domain with its DNS API token (#43) and the backup target off the VM (#45). It should start soon.
- **What it unblocks:** the central sign-in host (#52), users, admins, members, series and clone (#150), and the living server link's named live state (#853); through them step 10's People (#749), the next event and venues (#1305, #1306, built in Go public), step 9's sign-in and hub link, and step 11's signed-in hub; its HTTPS (#51) gives real phones step 11's alerts and installed app.

Finals, Games, the phone App and Cast were parallel tracks until 2026-12-17 and are now steps 9, 8, 11 and 13, each with its text. The Finals and Games tracks were one Games track until 2026-11-07 ([0025](decisions/0025-finals-and-games-modules.md)); since 2026-11-20 Finals is integrated as it is, and competitions live in Tournament ([0030](decisions/0030-finals-integrated-one-tourney-core.md)). The Themes track (#785) is done, so it is neither folded into a step nor open; its section stays below as its record.

### Themes (done)
- **Goal:** organisers who stick with presets get good ones: eight looks in the Theme studio's Pick a look, from neutral to bold, each with schemes that pass the contrast rules.
- **In it:** five new presets beside Default, Level up and Terminal: Esports (bold, angular, broadcast), Synthwave (pink and purple neon, a horizon grid), Arcade (pixel type, CRT glow), Cozy LAN (warm, soft, very round) and Daylight (light, with a sky). Each has 3–5 colour schemes, a platform font pair, corners, a background, a motion style and, for the advanced three, screen effects and widget templates. Cozy LAN and Daylight stay in the simple mode. The presets live with the others in `events/demo/themes/`.
- **How it runs:** design first. A script-built pack ([docs/design/themes.md](design/themes.md)) goes to the PO before any build. The [plan](plans/issue-785.md) and the pack stand in for the track's research pack and brief, because the PO chose the directions in the issue (2026-11-23). Then two build packages: Esports and Arcade, then Synthwave, Cozy LAN and Daylight.
- **Builds on:** the theme studio (#784): presets with schemes, font pairs, roundness, the background's looks and motion styles. It adds no migration. Its contract change is additive: a box opacity in the brand kit, two background looks and one more roundness (plan D11, D12).
- **Exit criteria:** the eight presets are in Pick a look; every scheme passes the contrast rules; the shots show each new preset on the screen, the hub and the phone.
- **Issues:** #785.

<a id="porting-plan"></a>
## Building on the legacy
The main features the platform takes from each legacy repo, from the code surveys and the [legacy inventory summary](legacy-inventory/README.md) (#76), whose feature map is complete: every legacy feature with its module, step, verdict and reason. This table is where each step starts, not a limit: for each feature the step chooses to reuse, adapt, rebuild, drop or add something new, and names the reason ([0020](decisions/0020-best-of-old-freely-new.md)). The summary also lists what the platform can offer [beyond the old system](legacy-inventory/README.md#beyond-the-old-system). **(new)** marks the main features the summary added; its feature map has the full list.

| Legacy repo | Reuse as is | Reuse with changes | Rebuild | Drop |
|---|---|---|---|---|
| canccusignage | Scheduler and windows, playback timing and bookmark maths, ADVT window and slideshow maths, scene precedence and readiness timers, sound engine rules, YouTube rules, playlist, item and schedule validators, duration parsers, asset validation and image and video parsers | Bookmark and session storage per zone, ADVT tick (one per zone on the server), directive model and history (bands become settings; Moments, step 4), the ticker and its appearance (Screen, step 3, [0018](decisions/0018-ticker-manual.md)), sound settings and log, asset catalog and replace, asset pipeline with the PPTX render job, web-asset allowlist per tenant, kiosk player with the device token, diagnostics; **(new)** trigger settings (bot and Moments settings schemas), photo carousel (step 3), spotlight (a Moments takeover), screen display settings, design tokens as the demo theme | Screen page and snapshot serving, adapter (becomes event consumers), admin UI (view-models kept), sound board commands, all persistence; **(new)** device identity and health | Auth, runtime/db, supervisor, legacy health, cue migrations, backfill CLIs, ops scripts, the screen-embed message protocol ([0010](decisions/0010-scope.md)), the stream directive kind |
| the signup site (pizza and tournament parts) | Pizza router tests, validators, menu filter, summary and orderer view, daily record and CSV; LAN display pure helpers (alive chrome, demo overlays, trends) | Pizza order lifecycle with transactions, events, reminder scheduler, admin, pizzerias and menus per tenant; tournament schedule, registration inside the module, scoring, roster autofill, leaderboard, final and photos; bot snapshots (to the bot); LAN reset (admin, step 10) | Voice handshake, session admin UI; stats fold and retention (bot, step 6); `postMessage` cues (Moments policy); LAN display views last (step 12) | The LAN signup itself (stays outside, [0005](decisions/0005-signup-site-stays-outside.md)), polls, polls RSS, browser trend state, debug flags, the manager heartbeat, admin password, registration and admin tokens in URLs |
| canccubot | Validators and formatters (the surviving parts), steam_cover, carousel_photo_naming | Storage logic on Postgres, intents, presence, voice, game, message counts, stats, tournament pure parts, tournament reminders and voice channels, `/ticker` commands publishing to Screen, ticker schedule into Screen's windows; **(new)** activity counts for the hot-game banner (the games module matches them and detects surges), screen announce commands (publish events), photo carousel menus, mini-tourney watcher posts (Finals events), finals cards (a Moments takeover, step 4, and a Screen widget, step 12) | Runtime and config (pool of clients), rights by role id, pizza cog, signage client (bus events), alerts (step 10), health; **(new)** trigger settings (per-tenant settings), `/platform status` (step 10) | Polls, RSS ticker, signage state timers, `/adminlink`, heartbeat watcher, worker stub, integration tests, help_cog, `/stream` stubs, the in-memory layer |
| canccumanager | Debounce state machine, log redaction (into the kit) | Health parse and poller, state-change events, alerts and reminders (its tests as the spec), webhook fallback, mute, ack and history, restart policy, status API, live-cast guard | DB layer, executor and action log, log sources, status page (admin health view); **(new)** kiosk restart as a Screen device command | Heartbeat to the signup site, hosted log source, bearer tokens and `X-Caller`, tailnet bind, systemd |
| thefinals_mini_tourney (ISC; its author's OK given 2026-11-07; integrated as it is, [0030](decisions/0030-finals-integrated-one-tourney-core.md)) | The app itself, deployed on its own and integrated as an external app (Finals, step 9); THE FINALS as the core's preset, its behaviour unchanged | finals-core (bracket engine, team builder, placement scoring and rankings) generalised into the platform's one tourney core for Tournament's official tournament (step 7) and, after version 1, its mini tournaments ([0031](decisions/0031-mini-tournaments-after-v1-day-schedules.md)); its provider shapes for `/finals` in the new bot; **(new)** bracket and champion cards on the screen and in Moments, keeping the mini tourney's own graphics and theming | **(new)** Discord sign-in through the platform, a hub link or tile | The planned `finals` platform module ([0025](decisions/0025-finals-and-games-modules.md)) |
| canccuplatform (legacy system repo) | — | Health shape (done in step 1), CI link check and shellcheck; its contracts are read as the spec for #34, #35 and each module contract | **(new)** kiosk reload as a per-device action (steps 3, 10) | Status, logs, restart and deploy scripts, runbooks, units, login link, the `postMessage` protocol, the heartbeat |
| canccudocs (plans only) | — | **(new)** 17 requirements not yet in the plan, proposed for steps 2b, 2c, 3, 4, 6, 10, 14 and 15 ([Gaps](legacy-inventory/README.md#gaps-from-the-legacy-plans)) | — | Plan index, workspace, legacy docs ([0002](decisions/0002-no-legacy-history-or-docs.md)) |
| canccustream (decommissioned) **(new)** | — | — | Ideas only for Cast (step 13): cast events instead of webhooks, the cast page, a test sender, the stall-grace rule and encoder findings | All code: RTMP ingest, compositor, slot daemon, scripts, units |

Order rationale: Screen consumes pizza, tournament and bot events, so Screen core and Moments go first and feeds are wired in later. Dropped features are listed in [0010](decisions/0010-scope.md) and, each with its reason, in the summary's [feature map](legacy-inventory/README.md#feature-map).

**Changes of order found by the summary,** flagged for the product owner; the step texts above change only after confirmation (details in [the summary](legacy-inventory/README.md#changes-of-order-flagged)):
- **OC1.** Tournament (step 7) reuses the signup site's code, not the ISC code; step 7 already limits the OK to that author's code, but step 0's postponed item and AGENTS.md still tie it to step 7. Only the Games track waits. *Settled 2026-11-07: the OK is given and the mini tourney is the Finals track's ([0025](decisions/0025-finals-and-games-modules.md)). Since 2026-11-20 Tournament also runs on the tourney core, finals-core generalised ([0030](decisions/0030-finals-integrated-one-tourney-core.md)).*
- **OC2.** Step 5's exit "shows on the screen" needs Screen's pizza consumer (step 12). Proposed: step 5's exit becomes "an order runs end to end and publishes `pizza.order.*` events (contract-tested)"; step 6 adds "the bot posts the order" and step 12 adds "the order shows on the screen".
- **OC4.** The bot's alert relay and `/platform status` land in step 10, not step 6.
- **OC6.** The scope of the legacy bot data migration (step 6) depends on the product owner's answer about data held by the signup site. *Dropped 2026-12-09: nothing is migrated ([0033](decisions/0033-nothing-migrated-only-the-token-moves.md)).*
- **OC7.** The tenancy answers of the summary are inputs to the tenants contract (#48), so they are confirmed before #48 starts.
- **OC8.** The bot's tournament side (step 6) needs the tournament API and events of step 7: step 6 builds it against the event catalog (#34) with contract tests, and it goes live with step 7.

## Not scheduled yet
- **Later, or in the backlog** ([0022](decisions/0022-product-vision.md)): a director desk, game-aware voice lobbies, quests, a dry run, one standings table, LFG inside Games, casual sessions in Tournament (the rosters and rounds for casual play, [0030](decisions/0030-finals-integrated-one-tourney-core.md); see step 7); sponsors and a load harness for the large event.
- **Mini tournaments for any game in the catalogue** ([0031](decisions/0031-mini-tournaments-after-v1-day-schedules.md)): run by the players like Finals, in Tournament on the tourney core, with each game's competition rules from Games (team size, teams per match, a default format). After version 1; the core is built fully general in step 7, so adding them is cheap.
- **Voices** (text to speech, pluggable providers, cached by text; a local provider by default so a small event needs no account). It follows Moments when time allows.
- **An Info screens edition** (the product owner, 2026-12-19): LANstage's general modules sold or offered as an info screen system for any venue or organisation, not only LAN events. A later possible stage, not a step yet.
  - **What it reuses:** the general modules. Screen (player, zones, layouts, playlists, schedules, widgets, kiosk pairing, the fit rules, PowerPoint and video), Moments, Agenda, Notify, Theming, Tenants and Admin; Pizza, Voices and Cast where they fit. The LAN modules (bot, games, tournament, matches, finals) stay off by feature flag.
  - **What it would need:**
    1. sign-in beyond Discord (email, Google, Microsoft), on the built provider seam ([contracts/admin.md](../contracts/admin.md#sign-in-providers), Sign-in providers);
    2. an always-on customer beside the event with a start, an end and an archive: retention, the alert window and the hub assume events end;
    3. a neutral preset: words, default layouts and demo data without LAN terms;
    4. the signage features it lacks: calendar feeds, weather, RSS and news, social feeds, managing many screens across sites;
    5. the player's behaviour offline: the roadmap does not plan an offline-first player today ([0022](decisions/0022-product-vision.md)); this edition would decide again.
  - **Its name:** LANstage stays the LAN edition; the general edition's name is decided with it.
  - **How it starts:** like any step, with a research pack and the product owner's plan ([0023](decisions/0023-step-design-briefs.md), [0026](decisions/0026-briefs-are-research-packs.md)). Until then, the door stays open cheaply: no LAN-only words in the general modules' contracts; sign-in only through providers; an always-on customer kept in mind when step 10's venues and series work is planned.

## Open questions
- **Domain and DNS:** who provides the platform domain and a DNS API token for DNS-01 certificates. Blocks HTTPS, #5 and step 2b items 4–5.
- **A separate dev VM before real event data comes to the VM?** To be asked of the hoster then ([0012](decisions/0012-development-on-the-vm.md), [0021](decisions/0021-no-fixed-dates.md)).
- **Cast over a remote VM:** see Parallel tracks.
- **Deploys while tenants are live:** "no deploys while any tenant is live" ([0013](decisions/0013-multi-tenant-core.md), item 22) can block every deploy once live periods overlap; a deploy window or per-tenant pinning beyond the screen bundles (item 23) is not decided yet.
