# Step 11 brief: the phone app

The App track became step 11, the phone app, on 2026-12-17; the research pack below keeps the track's name. The plan for the step's first part comes first: [Plan](#plan).

**Refreshed against main at 105e2eb31f4c3abf05959e4f7879b2eaea4c7294** (2026-12-19, #1309). The pack was written on 2026-11-16, before most of the hub existed. The App track is now roadmap step 11, which starts after Go public's HTTPS and sign-in (#51, #52; [roadmap](../roadmap.md#11-phone-app)). This refresh checked every claim against that commit:
- [What is built](#what-is-built) replaces "What step 3 already built", each line with its file or issue.
- Each key flow, port / drop / invent line and proposed issue now says what main has (built, half built or left), and which proposed issues main has already done or overtaken.
- [The Go-public split](#the-go-public-split) says what waits for #52, #150 and #853 and what can be built before them.
- In the [question bank](track-app/questions.md), each answered question is marked with where it was answered. Seven new questions (D21, D22, E15, L12, L13, P11, P12) each say why main raised them.

The directions, the principles and the mockups stay. Only [mockup 19](track-app/19-hub-map.svg) (the hub's map) is redrawn, because main moved its paths. The other mockups are still proposals for pages that are not built yet, and the table [Every mockup](#every-mockup) notes where main now differs. The plan stays the session's job, and the roadmap is #1307's.

The research pack for the product owner's brainstorming session on the [App track](../roadmap.md#11-phone-app) (epic #160), issue #171. It follows the [outline of a research pack](README.md#outline-of-a-research-pack), the product owner's decisions of 2026-11-14 on #160 (the Wi-Fi password for members; following one run-of-show item), and the lead's note on #171 that points this track at the accepted design guideline ([docs/design](../design/README.md)). After this merges, the lead runs the session over as many rounds as it takes, writes the final plan into this brief (`## Plan`) and rewrites the track's issues; the product owner accepts the plan before any build starts.

> **Source update (2026-11-20, #677).** The [mini tourney](../legacy-inventory/thefinals_mini_tourney.md#refresh-2026-11-20) and [canccubot](../legacy-inventory/canccubot.md) inventories were refreshed. The legacy now signs players in from a Discord link: `/finals` hands out a 15-minute signed token in the link's fragment, which the page swaps for a 7-day cookie and removes from the address; until then the page shows only "open the link from Discord". What it touches, with no decision of this pack changed:
> - [E4](track-app/questions.md#e4-discords-in-app-browser-and-other-in-app-browsers) and [E5](track-app/questions.md#e5-signing-in-from-an-installed-hub): a live example of both. The link opens in Discord's own browser, so the session lives there only, and a player who later opens the page elsewhere is signed out.
> - The port table's "`?token=` links" and "player rights kept in one browser's storage" rows: upstream the tourney already moved its player rights to a Discord session (individuals on any device); the drop stands, since the platform's sign-in replaces both.

**In this pack**
- This file has the goal, what was read, what is built, how others solve it, three directions and the recommended one, the key flows, port / drop / invent, the proposed issue changes and the Go-public split.
- [track-app/questions.md](track-app/questions.md) is the question bank: 86 questions in six themes, each with options and a recommendation, each marked against main and answered (2026-12-24). The IDs (U3, D4, …) are used throughout.
- [track-app/](track-app/) holds the plan's 13 drawings (`*-390.png`, `*-1280.png`; [Drawings](#drawings)) and 19 SVG mockups, drawn new, with the demo event only. GitHub shows them inline below. Attendee pages are drawn in the demo theme's "Demo night" colours, because the hub takes the event's theme. Organiser pages are drawn in the admin look. The mockups draw phone frames. Since [0032](../decisions/0032-hub-equal-on-pc-and-phone.md), every hub page also needs a desktop layout.

## Plan
The product owner answered the questions of this pack on 2026-12-24 (#1560), for the step's first part. Eight were asked anew on a decision page in plainer words, with new drawings made from made-up event data in the theme Synthwave: P10, L13, L2, D7, U4, U3, L3 and L11. The answers: **P10 A, L13 A, L2 A, D7 A with a note, U4 A, U3 A, L3 A, L11 B**, and **U10 C**. Every other question goes as the pack recommends, and the ones the decision page called a later part wait for it. Each answer is in [the question bank](track-app/questions.md#answered-2026-12-24). This plan turns the answers into the first part's design and its five packages. It bounds their build: each issue's Room to design is measured against it ([0026](../decisions/0026-briefs-are-research-packs.md)), not against the pack's recommendations below. The research below stays as it was, with short pointers where the answers overrode it.

### The product owner's words
- **A web page, not a mobile app** (2026-12-25, #1582): "nobody should think that this is a real mobile app". A visitor reads "shortcut", never "app": More's entry and its page are Add a shortcut, the offer on Now says Add {event} to your home screen (on a PC: to your desktop). Only the browser's own menu names (Install app) keep the word. Code names (`/notify/app`, `app.js`, `data-app`) stay; where the pack below says "the app" or "Get the app", read "the shortcut" and "Add a shortcut".
- **D7:** "Why only one item at a time? It would be better if attendee could follow as many items as he wants?" So there is **no limit on followed items**. This replaces the decision of 2026-11-14 on #160 that an attendee follows one run-of-show item; wherever the pack below says "one item", read "any number of items".

### Direction
**C, guest first, grows with you** (L1, settled in November): everything a guest may see works without signing in (U1 A, U2 A), and signing in adds your own things.

### What the answers decide
- **Build the first part now, before Go public** (P10 A): the menu, Schedule, Now, alerts and the app. Nothing in it needs the event's domain; it works in a browser at once. Browsers allow a service worker, push and installing only on https or `localhost`, so real phones get alerts and the installed app once the event has an https address (#51). Until then the alert and install parts are built and tested on `localhost`, and a page served over plain http says why alerts cannot be turned on here yet (E15). The [roadmap](../roadmap.md#11-phone-app) says the same.
- **Now is the first page** (L13 A), at `/`, the address the screens' code opens today (D21 A): it takes the front door's place. Each box shows only when it has something to say, in this order: your own things (signed in), what is on now and where, what is next with its delay, the crew's latest message, an open pizza order, the hot game, the Wi-Fi and one line on what the big screen shows. Your own things come from each module's `me/summary` (D18 B) and are hidden when there are none (L10 A).
- **One menu** (L2 A, L12 A): on a phone **Now, Schedule, Games, More** at the bottom, and a **bell** at the top with the number of unread news; Food and Play are under More. A PC shows them all in one top row. A module that is switched off is never in the menu. Signing in and checking in stay one task on a page, without the menu (L8 A).
- **Following any number of items** (D7 A, with the note): Schedule is one list per day with a star on each row that can be followed; a tap opens the item, which a PC opens beside the list. Each followed item is told about 10 minutes before it starts and when it moves or is cancelled. A guest who taps a star is asked to sign in.
- **Asking for alerts** (U4 A): one card on Now, then our own short question, and only after its "Turn on alerts" the browser's. "Not now" costs nothing, and the card stays away that day. On an iPhone our steps for the home screen come first, because alerts do not work there without it (E3 A).
- **The bell page** (U3 A): news first, the switches below. On from the start: Schedule, From the crew and Your own things. Off: Food (a new order) and Tournament (a sign-up opens). One line says how many alerts can come and when it is quiet; held news still shows, with a small mark (U6 A).
- **How lively** (L3 A): the event's look and the games' art. Things move only when something changes (a new time, a game getting hot, your match called), and never with confetti on the phone.
- **What it is called** (L11 B): the event's own name under the icon (L5 A), and **What's on now** beside the code on the screens, in place of "The event hub".
- **Who plays what is public** (U10 C): guests may see the names too, once the bot sends them to the hub. It is a later part (P3, P12); [bot.md](../../contracts/bot.md#who-plays-what) still gives the names to members only and changes then.
- **Everything else as recommended**, among them: Notify draws the pages (D1 A); one background worker for the hostname, which keeps admin's offline page (D22 A); the code on a screen opens that screen's place (D5 A); pages read again when opened and once a minute while seen (D6 A); a guest's alert key stays in their browser (D20 A); following and your own things use today's membership seam until joining exists (P11 A); Organiser tools under More for the crew (U13 A); the offer to get the app after alerts are on or on a second visit (U5 A); Now, the schedule and the latest news open without a network (D19 A, E1 A); a guest's privacy page for what this browser gave us (U12 A); at most 150 KB on the first visit (O1 A); a fan-out test with 2,000 subscriptions (O3 A); no calendar file (D8 A).

### Drawings
Thirteen drawings, at 390 px (`*-390.png`) and 1280 px (`*-1280.png`), each shown below beside the package that uses it. They win over the pack's mockups [03](track-app/03-now.svg), [04](track-app/04-schedule.svg), [05](track-app/05-install-guide.svg), [06](track-app/06-alerts.svg) and [09](track-app/09-more.svg), which are marked **replaced** in [Every mockup](#every-mockup), not redrawn. The offline mark still follows [mockup 17](track-app/17-states.svg). One drawing is of the option not taken: [five-390.png](track-app/five-390.png) draws L2 B, alerts as a fifth button in the bar and no bell.

### The packages
Five packages, one issue each, all risk normal; additive contract parts ship with the code that uses them ([0029](../decisions/0029-additive-contracts-ship-with-consumers.md)). A package that changes how something looks is accepted by the product owner, with its shots at 390 and 1280 px beside its drawings.

| # | Package | What it holds | Questions | Drawings | Waits for |
|---|---|---|---|---|---|
| 1 | #1555 one menu everywhere | the bar and More, built once for the TypeScript and Python pages, on every attendee page; the bell's place; Organiser tools for the crew; the three old bars gone | L2, L12, L8, U13, D2 | now-390, more-390, now-1280 | |
| 2 | #1556 Schedule and following | Schedule and one item's page; the `schedule` topic's personal part with any number of followed items, the reminder 10 minutes before, a delay and a cancellation | D7, D6, D8, E7, P11, O1 | sched-390, item-390, sched-1280 | #1555 |
| 3 | #1557 Now | Now at `/` with its boxes; For you through `me/summary`; the place from the screen's code; "What's on now" by the code | L13, L3, L10, L11, D1, D5, D16, D17, D18, D21, E2, U2 | now-390, guest-390, now-1280 | #1555, #1556 |
| 4 | #1558 alerts | the card and our question; the bell page with its starting choices and devices; the guest's subscription and its claim; one background worker; a lost token; the 2,000-subscription test | U4, U3, U6, D9, D20, D22, E4, E6, E12, E15, O2, O3 | ask-390, bell-390, bell-1280, guest-390 | #1555, #1556 |
| 5 | #1559 the app on the phone | the manifest and the icon with its number; the offer and the iPhone steps; offline pages; a guest's privacy page | U5, L4, L5, D3, D19, E1, E3, E14, U12 | icon-390, ios-390, more-390 | #1557, #1558 |

Packages 3 and 4 run in parallel once 1 and 2 have merged.

All five issues are **new**: they take the place of the pack's proposed [A1](#a1--the-hub-shell-rewrite-normal) (the hub shell) and [A2](#a2--alerts-in-the-hub-rewrite-normal) (alerts in the hub), split by what people see. The pack's A3–A6, reactions and the series hostname stay proposals for the later parts below. #1281's hub-bar line is done with #1555.

**Done means** (the first part, P8): on the demo stack somebody scans the screen's code, sees now and next, turns on alerts, and gets a delay's alert within 10 seconds. The step's whole exit (P8 A) waits for its later parts.

#### 1 · One menu everywhere (#1555)
Now with the menu, on a phone and a PC, and More opened:

<img src="track-app/now-390.png" alt="Now on a phone: the bell at the top, Now, Schedule, Games and More at the bottom" width="390"> <img src="track-app/more-390.png" alt="More opened: Food, Play, Get the app, Privacy, Organiser tools for the crew, Sign out" width="390">

![Now on a PC: Now, Schedule, Games, Food, Play and More in one top row, with the bell](track-app/now-1280.png)

#### 2 · Schedule and following (#1556)
One list per day with a star on each row, and one item's page:

<img src="track-app/sched-390.png" alt="Schedule on a phone: a day switch, filters, a star on each row, a delay and a cancelled item" width="390"> <img src="track-app/item-390.png" alt="One item's page with its star" width="390">

![Schedule on a PC: the list with the item open beside it](track-app/sched-1280.png)

#### 3 · Now (#1557)
Now for somebody signed in (drawing `now-390.png` above) and for a guest; the guest's alerts card comes with package 4:

<img src="track-app/guest-390.png" alt="Now for a guest: the alerts card, now, next, the crew's message, the pizza order, the hot game, the Wi-Fi without its password and the big screen's line" width="390">

On a PC, Now has two columns (drawing `now-1280.png` above).

#### 4 · Alerts (#1558)
Our question before the browser's, and the bell page on a phone and a PC:

<img src="track-app/ask-390.png" alt="Our own short question before the browser asks" width="390"> <img src="track-app/bell-390.png" alt="The bell page: news first, the switches below" width="390">

![The bell page on a PC: news and the switches side by side](track-app/bell-1280.png)

#### 5 · The app on the phone (#1559)
The icon with the event's name and its number, and the iPhone's steps for the home screen; More (drawing `more-390.png` above) holds "Get the app":

<img src="track-app/icon-390.png" alt="The event's icon on a home screen with its name and a number" width="390"> <img src="track-app/ios-390.png" alt="The iPhone's steps for the home screen" width="390">

#### The option not taken
L2 B, alerts as a fifth button in the bar, drawn for the decision; the product owner chose A, the bell:

<img src="track-app/five-390.png" alt="Not chosen: Now with five buttons in the bar, Alerts the fourth" width="390">

### Later parts, after Go public
These wait for Go public's sign-in, members and the bot's named reads (#52, #150, #853), in this order (P2 A): signing in inside the installed app, tested first (E5); joining the event (U8, A3); the privacy page with export, delete, leave and the dates (U11, D12, D13, D14, L7, E10, E11), ready before the dress rehearsal (O5); who plays what, for guests too (U10 C, P3, P12, D11); reactions (U7, P5); one icon that lives on from event to event (D4 B, L5 B); the recap afterwards (P6 B); the access summary (D15); the alert key in the backups off the VM (O4); check-in from the door's code as today (U9). Their issues are written when Go public's plan is accepted, from the pack's [proposed issues](#proposed-issue-changes) as the answers change them.

### Out of the first part
Signing in inside the installed app, joining, the full privacy page, Play's names, reactions, the series hostname and the recap (the later parts above); polls (P9 A); a calendar file (D8 A); confetti on the phone (L3).

## Goal
Attendees follow the event on their phone or PC, equally ([0032](../decisions/0032-hub-equal-on-pc-and-phone.md)), and organisers reach admin safely from anywhere ([0022](../decisions/0022-product-vision.md), roadmap). The hub is a PWA only, with no store app. Guests get event-wide notifications without signing in. The hub opens to the public only after the go-public checklist.

The roadmap lists six items in order: the hub shell (reached from the Pulse screen's QR), notifications on the `notify` module, the signed-in hub (joining at the venue or with the event's link; admin from the internet behind a switch), Play (the player's side), the privacy centre (before the dress rehearsal, step 15) and memories (opt-in). Its exit criteria are "set when the track is planned": [P8](track-app/questions.md#p8-the-tracks-exit-criteria-the-roadmap-says-set-when-the-track-is-planned) proposes them.

## What was read
- **Decisions:** [0022](../decisions/0022-product-vision.md) (the vision and the App track's rules), [0027](../decisions/0027-product-decisions-2026-11-07-08.md) (joining by venue, link or QR; every account a Discord account; 12-month anonymisation; check-in never mandatory; the Go-public track), [0013](../decisions/0013-multi-tenant-core.md) (the tenant from the hostname; privacy items 30 and 31), [0010](../decisions/0010-scope.md) (no page embedding; polls dropped), [0011](../decisions/0011-hosting-on-remote-vm.md) (the remote VM), [0020](../decisions/0020-best-of-old-freely-new.md), [0023](../decisions/0023-step-design-briefs.md) and [0026](../decisions/0026-briefs-are-research-packs.md) (briefs), [0029](../decisions/0029-additive-contracts-ship-with-consumers.md) (additive contracts ship with their code).
- **The roadmap:** the [App track](../roadmap.md#11-phone-app), the parallel tracks' start rule, and the dress rehearsal's "the App track's privacy centre is in place before it" (step 15).
- **The design guideline:** [docs/design/README.md](../design/README.md) (decisions 3, 5 and 6: one delay badge, the bar ends in More, one continuous run of show; Q6 and Q7), sheet 7 "The event up front, one task per page" in `mockups.html` (the attendee pages' style, built for check-in in #441), and the App track's rows in [experience-map.md](../design/experience-map.md#app-track-160--171) (reactions; the crew remote is Moments', on the organiser shell's Screens tab, #112).
- **Contracts it builds on:** [notify.md](../../contracts/notify.md) (topics, Web Push, the inbox, check-in, the hub's table and privacy page), [tenants.md](../../contracts/tenants.md) (joining, info-page mode, admin access, privacy flags and retention, hostnames, series), [contracts/README.md](../../contracts/README.md#privacy-export-and-delete) (the export and delete convention), [agenda.md](../../contracts/agenda.md) (now and next, visibility, quiet changes), [screen.md](../../contracts/screen.md) (the hub QR, `GET /api/screen/now`, the widgets' QR targets), [theming.md](../../contracts/theming.md#the-phone-hub) (the hub's manifest and tokens), [bot.md](../../contracts/bot.md) (who plays what), [games.md](../../contracts/games.md) (the catalogue and follows), [events.md](../../contracts/events.md) (people in events, the tournament's check-in).
- **Legacy inventories:** the [summary](../legacy-inventory/README.md)'s opportunities N8 (one event hub on the phone), N9 (notifications people choose) and N13 (privacy self-service); the [signup site](../legacy-inventory/signup-site.md) (the pizza and tournament pages reached by `?token=` links from Discord, the public schedule and leaderboard); the [mini-tourney](../legacy-inventory/thefinals_mini_tourney.md) (lobby ids on pending matches; in-page dialogs because phones block native ones, P13); [canccubot](../legacy-inventory/canccubot.md) (fixed DMs with no opt-out).
- **The epic and its issues:** #160 and its planned items A1–A6 (no issues yet), the product owner's decisions on #160 (2026-11-14), the lead's comment on #171; the issues the hub depends on or touches: #52 (central sign-in, with the PWA round-trip criterion), #150 (users, members, privacy flags, retention), #51 (the go-public checklist), #294 (no check-ins for presence opt-outs), #119 (pizza's attendee pages, "ready to sit inside the phone hub"), #122 (the bot's presence), #112 and #115 (step 4's crew remote and announcements), #193 (the Apps track).
- **Step 4's pack and plan:** reactions handed to this track ([P4](step-4-moments/questions.md#p4-reactions-step-4-or-the-app-track), mockup [15](step-4-moments/15-reactions.svg)), memories left here ([P10](step-4-moments/questions.md#p10-memories)), and the crew remote on the organiser shell's Screens tab (mockup [04](step-4-moments/04-crew-remote.svg)).
- **Read again for the refresh (2026-12-19):**
  - Decisions: [0032](../decisions/0032-hub-equal-on-pc-and-phone.md) (equal on PC and phone) and [0034](../decisions/0034-names-are-public.md) (names are public), and #882 (nobody hides from the counts: the presence opt-out went).
  - Plans: the Games plan ([track-games.md](track-games.md), its U1 B: Games is a hub tab) and step 7's plan ([step-7-tournament.md](step-7-tournament.md): the player's pages, check-in as presence in the lobby).
  - Issues: #1281 (one hub bar on every hub page), #1222 (on-screen times become settings), #1298 (the membership seam), #52, #150, #853 and #166 (Go public).
  - The code on main: `modules/notify`, `modules/games`, `modules/tournament`, `modules/pizza`, `modules/agenda`, `modules/moments`, `modules/bot`, `modules/tenants`, `modules/admin`, `modules/screen`, `modules/theming`, `packages/ui`, `packages/kit-py`, `packages/kit-ts`, `deploy/Caddyfile` and `scripts/demo-screenshots-*.mjs`.

## What is built
Checked against main at 105e2eb3. When the pack was written the hub had no pages. Now it has a front door, Play, and the Food, Tournament and Games pages, each drawn by its own module with its own bar. The phone's side of alerts is still missing: no manifest, no service worker for the hub, no subscribe script, no alerts page and no inbox page. Paths are relative to the repo root.

### The hub's pages
| What | On main | Evidence |
|---|---|---|
| The event's front door at `/`, the hub's home today | Built (#750) | `modules/notify/src/lanstage_notify/front_door.py:108` and `front_door_views.py`. Caddy hands it the bare `/` (`deploy/Caddyfile:377-381`). It shows an urgent announcement pinned on top, "What's on" with Moments' live announcements (#780), now and next, a card each for Food, Play and Games (`PUBLIC_PAGES`, `front_door_views.py:19-23`, each hidden while its `<module>.enabled` flag is off) and "Crew & organisers". Tests: `modules/notify/tests/test_front_door.py`, `test_front_door_announcements.py` |
| `/notify/` | Redirects to `/` (308, query kept) | `deploy/Caddyfile:160-166`. The pack's "the hub's address is taken by admin" is overtaken. The topic list is at `/notify/admin/topics` (`topic_pages.py:261`), in admin's menu |
| Play, `/notify/play` | Built (#948) | `play_page.py:56` and `play_views.py`. It shows the urgent "where to go", my matches and my next sessions, read from the tournament's `me/summary`, `me/matches` and `me/sessions` (`hub.py:89`). There is a sign-in card for a guest and a join link for a non-member. The page is off while `tournament.enabled` is off. Shot at phone width only (`scripts/demo-screenshots-tournament.mjs:48`) |
| Games, `/games/` and `/games/{id}` | Built (#1267, #1297) | The games module serves them: `modules/games/src/pages/index.ts:82`, `:179`. Follow and unfollow (`:245-246`) are saved to Notify's follows. A surge sends a push on topic `game` (#1294; `modules/games/src/topic.ts`). There are the wiki link and the crew's notes for members, and the store links (`game-view.ts:123-166`). Shot at 390 and 1280 px (`scripts/demo-screenshots-games.mjs:55-57`) |
| Food, `/pizza/…` | Built (#119) | `modules/pizza/src/pages/food.ts:97-298`, with a desktop layout (`modules/pizza/static/hub.css:103`) |
| The tournament's attendee pages, `/tournament/…` | Built (step 7) | My sessions (`modules/tournament/src/pages/hub.ts:41`, with sign-up, "I can't make it" and its undo), standings (`:152`), champions (`:191`) and "Share a moment" (`pages/footage.ts:71`). There is no session page and no match page for attendees, and the lobby id is not shown to them (`routes-me-play.ts:46-52` gives the room only) |
| Check-in, `/notify/check-in` | Built (#227, #441) | `checkin_page.py:256-258`, server-rendered with every state and the venue's Wi-Fi on its done page |
| Privacy, `/notify/privacy` | Text only | `checkin_page.py:236-252`. It says what signing in and checking in keep. It offers no export or delete: those are left to "the App track's privacy centre" |
| Now (mockup 03), Schedule and an item's page (04), Alerts and the inbox (06, 07), More as a page (09), Join (08), the install guide (05) | Not built | No routes in `modules/notify/src`. The agenda's own pages need crew rights (`modules/agenda/src/lanstage_agenda/web.py:83-91`) |
| A link to `/notify/join` | Linked, not served | Play's "Join the event" (`play_views.py:49`) leads to a page no module serves. [notify.md](../../contracts/notify.md#the-hub) lists it, and the tenants join API it needs is #150 (Follow-up in the PR) |

### The hub's frame and bar
| What | On main | Evidence |
|---|---|---|
| One hub bar | Not built: three copies in two shapes (#1281) | Games: Now · Games · More, with More a popover holding Food, Play, Privacy and Sign in or out (`modules/games/src/pages/kit.ts:25-56`). Food: Now · Food · More (`modules/pizza/src/pages/frame.ts:15-60`). Tournament: Now · Play · Sign out (`modules/tournament/src/pages/kit.ts:185-235`). Notify's own pages have no bar: they use the kit's poster with one card (`packages/kit-py/src/lanstage_kit/ui_views.py:68`). `packages/ui` has a `hub` surface and `eventTokens("hub")` (`packages/ui/src/components.ts:95`, `theme.ts:120`), but no bar |
| Games as a tab | Decided, not built | The Games plan took U1 B: Games is the third tab, after Now and Schedule, and on a phone the rest sit behind "2 more" ([track-games/questions.md, U1](track-games/questions.md#u1--where-games-lives-in-the-hub)). Until the bar exists, Games is a card on the front door (`front_door_views.py:18`) |
| Desktop layouts (0032) | Per module | Each module's own `hub.css`: games `static/hub.css:136`, tournament `:229`, pizza `:103`. `packages/ui/ui.css` has no hub surface rules. The front door uses the shared poster layout |
| The Theme studio's hub sample | Built | `modules/theming/src/preview-samples.ts:54-75` |

### Alerts, install and the phone's side
| What | On main | Evidence |
|---|---|---|
| Notify's backend | Built (#188, #225, #226, #227, #228) | Topics, per-event configuration, Web Push (VAPID, `aes128gcm`), guest subscriptions with a token and the claim (`subscriptions.py:180-220`, `:300`), the inbox API (`inbox.py:125`), choices, follows (`follows.py`), quiet hours, the hourly cap, Discord DMs and the fallback, export and delete (`me.py:144-147`), archive and retention. See [modules/notify/README.md](../../modules/notify/README.md) |
| Follows with push | Built for games (#1294) | The `game` topic's personal part with entity `game` ([notify.md](../../contracts/notify.md)). The `schedule` topic still has only its event-wide part (`modules/agenda/src/lanstage_agenda/topic.py:31-41`), so following one item (D7) is not built |
| The hub's service worker, the push subscribe script, the pre-prompt, the install guide | Not built | Notify's static files are only `check-in.js`, `notify.css` and `topics.js`. `GET /api/notify/push-key` exists (`push.py:69`). So no page on main makes a push subscription. A game follow reaches a person through a Discord DM, or not at all |
| The web app manifest | Contract only | [theming.md, The phone hub](../../contracts/theming.md#the-phone-hub). `modules/theming/src` has no manifest endpoint. The icons are built (`icon_urls`, `modules/theming/src/theme.ts:29`) |
| A service worker at scope `/` | Built, for admin | `modules/admin/src/lanstage_admin/static/shell.js:6-8` registers `/admin/static/sw.js` with scope `/` on every signed-in organiser page (`Service-Worker-Allowed: /`, `pages.py:144-146`) for the offline page. The hub's worker must live with it (D22) |
| Lost-token recovery (E12) | Not built | Ownership is the session or the token only (`subscriptions.py:164-166`). A second subscribe with the same endpoint is still 409 `subscription_exists` (`:197-202`) |
| Delivery health and the crew test | Built (#782) | `health_box.py`, `crew_test.py` (O7) |

### Sources the hub reads
| What | On main | Evidence |
|---|---|---|
| The agenda's reads | Built | `GET /api/agenda/now`, `/items`, `/items/{id}` by visibility (`modules/agenda/src/lanstage_agenda/items.py:306-309`, `access.py:73-82`). `agenda.item.removed` is emitted (`edits.py:240`) |
| Moments' live announcements | Built (#780) | `GET /api/moments/announcements/live`, no right needed, follows the info-page mode (`modules/moments/src/announce/live.ts:52`) |
| Screen's now | Built | `GET /api/screen/now?zone=` (`modules/screen/src/compose/routes.ts:60`). It follows the info-page mode, and it names `now_playing`'s players to members only |
| The hub QR on the screens | Built, no zone | `props.url` `/notify/` (`modules/screen/src/compose/layouts.ts:67`, [screen.md](../../contracts/screen.md)), which Caddy sends on to `/`. There is no `?zone=` (D5). The hot game's QR opens `/games/<id>` (`compose/hot-game.ts:111-118`, #1299) |
| The bot's presence | Counts only | `/internal/bot/presence/playing` and `/voice` for screen and games only (`modules/bot/src/lanstage_bot/presence_paths.py:148-149`). The named `GET /api/bot/presence/playing` and `/voice` are in [bot.md](../../contracts/bot.md#who-plays-what) only (#853). The Games page's "Playing now" reads them, so it never shows (`modules/games/src/person.ts:132`) |
| The tournament's `me/summary` | Built, the only one | `modules/tournament/src/routes-me-play.ts:155` ([tournament.md](../../contracts/tournament.md)). contracts/README.md has no `me/summary` convention. Pizza defers it to this track's D18 ([pizza.md](../../contracts/pizza.md)) |
| Match check-in | Ruled out | Check-in is presence in the lobby, so `checkin_enabled` is always `false` ([tournament.md](../../contracts/tournament.md)). notify.md's "The hub" still names `tournament:<ref>` check-in codes (Follow-up in the PR) |
| Reactions | Not built | Moments reserves the class only (`modules/moments/src/arbiter.ts:17`). [moments.md](../../contracts/moments.md) says "the App track, later" |
| Memories, a recap | Not built | Nothing reads `memories_opt_in`, which exists only as a default (`modules/tenants/src/lanstage_tenants/users.py:35`) |
| Export and delete per module | Built in five modules | notify (`me.py:144-147`), pizza (`record-routes.ts:173,249`), tournament (`privacy.ts:301,307`), moments (`settings-routes.ts:209,215`), matches (`privacy.ts:155,161`). Games, bot, agenda and screen serve none. Games keeps follows in Notify. The bot's presence is live only |

### Sign-in, membership and privacy (mostly Go public)
| What | On main | Evidence |
|---|---|---|
| Sign-in | Today's session | Admin's Discord round trip at `/admin/sign-in` (`modules/admin/src/lanstage_admin/auth_routes.py:257-259`), sessions in Postgres (`admin_sessions`), cookie `lanstage_session`, host-only (`auth_routes.py:115-123`). There is nothing for an installed app (E5). The central sign-in host is #52 (open): `contracts/admin.md` describes it, no code |
| Membership | A seam: every session is a member | `is_member` returns `True` (`modules/notify/src/lanstage_notify/access.py:57-65`). `everySessionIsMember` in games, tournament and pizza (`modules/games/src/http.ts:89`, `modules/tournament/src/people.ts:51`, `modules/pizza/src/people.ts:51`). The agenda's is in `access.py:54`. The join API, join codes and joining at the venue are in [tenants.md](../../contracts/tenants.md#joining-the-event) only (#150, open). #1298 records the seam as a known gap |
| Privacy flags | `memories_opt_in` only, not served | [tenants.md](../../contracts/tenants.md#privacy-and-retention) keeps one flag. `presence_opt_out` went with #882 (nobody hides from the counts) and `name_hidden` with [0034](../decisions/0034-names-are-public.md). `GET`/`PUT /api/tenants/me/privacy` has no route |
| Account deletion | Superadmin only, not routed | `DELETE /api/tenants/users/{id}` is in the contract only. Bot, games, moments and pizza already handle `tenants.user.deleted` (e.g. `modules/games/src/consumer.ts:142`). Self-service deletion is still "the hub's privacy centre" (tenants.md) |
| Leave (`DELETE /api/tenants/me/membership`) | Contract only | `contracts/tenants/event.openapi.yaml:405` |
| `admin_access` | Built and enforced | `check_admin_access` (`packages/kit-py/src/lanstage_kit/access.py:215-227`) and its kit-ts twin, in every module's pages. The default is now `internet` (`modules/tenants/migrations/003_admin_access_internet.sql:4`). Organisers set it on admin's access page. P7's switch is done |
| `info_page_mode` | Built and enforced | `check_info_access` (`packages/kit-py/src/lanstage_kit/access.py:189-206`), read by notify, agenda, games, pizza, moments, screen and the bot |
| Feature flags `<module>.enabled` | Built for pizza, games and tournament | `contracts/flags.yaml`, served by tenants (`current.py:238-239`), read by the front door and Play (E2) |
| Series, clone, a series hostname | Partly | `series_id` is a plain column "until the series table lands with #150" (`modules/tenants/migrations/001_tenants.sql:28`). The tournament and the bot have their own clone routes. No lasting series hostname (D4) |
| Retention | Partly | `presence_delete_at` is set at archive (`modules/tenants/src/lanstage_tenants/core.py:332-352`). `personal_anonymise_at` is contract only. Nothing emits `tenants.retention.reached` yet, and notify, games and pizza handle it |
| On-screen times as settings | Open (#1222) | Some tournament, screen and moments times are settings. #1222 makes the rest settings. The hub shows none of those times, so nothing here waits for it; the hub's own timings (D6's 60 s) are technical, not on-screen |

## How comparable products solve it
| Field | What they do | What we take |
|---|---|---|
| **Conference and festival apps** (schedule, my agenda, push, maps) | A schedule with "follow this session", live changes pushed, an offline copy; most attendees never create an account | Schedule and item pages, following one item (decided), a cached copy (D19). Not the account wall: guests first (U1) |
| **Stadium and arena apps** | Live scores and in-seat ordering, but low install rates, so the best of them work as a web page from a seat QR first | The QR handoff to a page that works at once; install offered later (U5); ordering stays in the pizza module's pages inside one frame (D2) |
| **Transit and airline apps** | A delay or gate change on the lock screen in seconds; the app shows the same state; urgent alerts are rare and trusted | One delay badge everywhere (design decision 3); the inbox holds everything pushed or not; urgent only for a called match or an emergency ([mockup 07](track-app/07-notifications.svg)) |
| **Ticketing and access apps** | Rotating QR codes that a screenshot cannot reuse; one tap to show the pass | Check-in by the rotating code exists; the hub adds its scanner and nothing that makes it look required (U9) |
| **Web apps that use push well** | Their own "get alerts?" question before the browser's; on iPhones, a guide to add the app to the home screen first; a clear way to turn alerts off | The pre-prompt (U4), the iPhone install guide (E3), a per-topic alerts page and "turn off all alerts on this phone" ([mockups 02](track-app/02-flow-qr-handoff.svg), [05](track-app/05-install-guide.svg), [06](track-app/06-alerts.svg)) |
| **Community chat apps** (Discord itself) | Where people already talk, join voice and get DMs | The hub does not chat: it links into Discord's voice channels (Play) and uses DMs as a fallback channel; Discord stays the second surface (0022) |
| **Account privacy dashboards** | "Download your data", "delete your data", per service, with what each holds | The privacy centre: what each module keeps, one download, delete per event, leave, delete the account ([mockup 13](track-app/13-privacy-centre.svg)) |

The lesson across them: the polished ones **work before they ask** (a page first, an install and an account later), **push rarely and predictably**, and **keep one truth** (the app and the alert never disagree). The hub's contracts already give it one truth: the hub, the screens and the bot read the same answers ([screen.md](../../contracts/screen.md#widgets), One source, two surfaces).

## Three directions
The same moment in each: 18:42 on Saturday, a guest scans the main hall screen's QR while dinner runs and the semi-final has just slipped ten minutes.

![Three directions side by side](track-app/01-directions.svg)

### A · The pocket screen
A read-only mirror of the Pulse: now and next, what the big screen shows, the latest announcement, venue facts and event-wide alerts. No sign-in anywhere; personal things stay on each module's own pages, reached by links.
- **Attendees:** open, read, turn on alerts; nothing knows them, so "your match is called" and "your pizza is here" never reach the hub.
- **Organisers:** nothing to set up; the screen's QR already points at it.
- **Venue staff:** no change.
- **Trade-offs:** the fastest and safest, and it meets 0022's guest rule on day one. But the phone stays five sites, the legacy's very problem (N8); Play and the privacy centre have no home, and the track's later items would have to be bolted on.
- **Cost: S.**

### B · The event companion
A signed-in personal app: a feed of your matches, orders, friends and who is playing, perhaps chat, with a crew mode inside.
- **Attendees:** the richest experience, after a sign-in wall.
- **Organisers:** a second admin on the phone.
- **Venue staff:** the same, by rights.
- **Trade-offs:** a sign-in wall breaks 0022 ("guests get event-wide notifications without signing in"), and almost nothing ships before #52, #150, steps 5–7 and the Games track. It needs a client-side app stack, a third way of building pages, and it duplicates the modules' pages.
- **Cost: L–XL.**

### C · Guest first, grows with you
One hub at three depths. A **guest** gets Now, Schedule and alerts at once. Signing in and joining add **For you** (your match, your order, your check-in), personal alerts, follows and the privacy centre. Anyone with a right sees one **Organiser tools** door into the organiser pages that already exist. Each module keeps its own attendee pages, drawn inside the hub's frame (one header, one tab bar, one install), so the phone is one app however many modules the event runs.
- **Attendees:** useful in the first three seconds, and more useful the more they let it know them.
- **Organisers:** nothing to build per event: the hub follows the run of show, the topics and the theme they already set; one door to admin on the phone.
- **Venue staff:** the same door, by their rights.
- **Trade-offs:** it needs a route map in the contract and a PWA scope over the whole event hostname (D3), and each module's attendee pages must use the frame's markup (D2). More moving parts than A, but each slice stands alone and ships when its data exists.
- **Cost: M.** Much of it is paid: Notify's backend, the check-in pages, the theme's manifest rules and the tokens exist.

## Recommended direction: guest first, grows with you
**C, with A's discipline for guests and nothing of B's wall.**

Why, boldly:
1. **The first three seconds decide everything.** A person who scans a hall screen gives the hub one glance. Now must answer "what's on, what's next, did anything change" before any question is asked; the install and the account come later, when they are worth something ([mockup 02](track-app/02-flow-qr-handoff.svg)).
2. **The screen is the heart; the hub is its pocket edition.** The hub reads exactly what the screens read (the agenda's now, Screen's view-models, Moments' announcements), so the hall and the hand never disagree. It does not compete with the screen for attention: it is calm, quick and readable in a dark hall (L3).
3. **One frame, many owners.** The legacy's failure was five sites reached by token links. The cure is not one giant app that owns everything (B) but one frame that every module draws its pages in: pizza keeps its ordering flow, the tournament its matches, and the attendee sees one app ([mockup 09](track-app/09-more.svg)).
4. **Grow with what exists.** Each slice of C ships when its data exists: the guest hub and alerts now, the signed-in hub with Go public, Play with the bot, reactions with Moments. Nothing waits for everything.
5. **Privacy is a feature, not a page at the end.** The person who gives the hub more (sign-in, check-in, follows) sees at every step what it keeps and can take it back, and a guest is never anything more than a push address.
6. **Regulars matter most.** Recurring events at one venue (0022) mean the same people come back several times a year. An installed hub that survives to the next event (D4 B) turns a one-off page into the event's app.

**Design principles for the track** (proposed for the session to keep, change or drop):
1. **Useful before it asks.** Every page a guest may read works without sign-in, install or permission.
2. **One truth.** The hub reads the same answers as the screens and the bot; it keeps no copy of any module's data.
3. **Push rarely, and say why.** Event-wide alerts are few, the cap and quiet hours are visible, and urgent means a called match or an emergency.
4. **One frame, many owners.** The hub draws the frame; each module draws its own attendee pages in it.
5. **Never a gate.** Joining, check-in and install are offers; no page hides behind one it does not need (0027).
6. **Calm in the hand.** The screen is the show; the hub uses the event's look and moves only when something changes.
7. **Take it back in one place.** Every opt-in has its opt-out on the same page, and the privacy centre shows and removes everything the event keeps on you.

**Since the pack** (2026-12-19), three things change how this reads:
- [0032](../decisions/0032-hub-equal-on-pc-and-phone.md) makes every hub page equal on PC and phone, so "in the hand" and "on the phone" read "on the phone or the PC".
- [0034](../decisions/0034-names-are-public.md) and #882 settle that names are public and nobody hides from the counts, so the privacy centre is about data, not about visibility.
- Main followed principle 4 halfway. Each module draws its own pages, but with its own bar, so "one frame" is still to build (#1281, L12).

## Key flows
Each flow for the user who meets it, with its mockup. Questions that change a flow are named.

### From the screen to the phone (guest)
The venue rail's QR opens Now on the event's primary hostname; a quiet card offers alerts; our own sheet explains them; the browser asks; the guest subscription is made, its token kept on the phone (U1, U3, U4, E3, D5).

**On main: half built.** The QR's `/notify/` reaches the front door at `/` (`deploy/Caddyfile:160-166`), which shows now and next without sign-in. The alerts card, the sheet, the browser's prompt and the subscribe script are left. The guest subscription API is built (`subscriptions.py:180-220`). The QR carries no zone (D5).

![QR handoff](track-app/02-flow-qr-handoff.svg)

### Now (guest, member, at night)
What is on and next for the zone, the big screen as text with reactions, the latest announcement, venue facts; For you on top for a member; the quiet-hours card at night (U2, U7, L3, D5, D6, D16, D17, D18).

**On main: half built.** The front door has now and next, the live announcements (D16 A, built by #780) and links to Food, Play and Games. The big screen as text, the venue facts, For you, reactions and the quiet-hours card are left. Whether Now grows from the front door or replaces it is L13.

*Replaced by the plan's drawings ([package 3](#the-packages)); kept for the record.*

![Now](track-app/03-now.svg)

### Schedule (everyone)
The run of show as one continuous list with the day switch, the delay badge and cancellations; one item's page, which every schedule notification opens, with **Follow this item** (decided on 2026-11-14); a filter by kind and zone kept on the phone (D7, D8).

**On main: left.** The agenda's reads exist (`items.py:306-309`). No attendee page shows them, and the `schedule` topic has no entity part for the follow.

*Replaced by the plan's drawings ([package 2](#the-packages)); kept for the record.*

![Schedule](track-app/04-schedule.svg)

### Installing (attendees)
Chrome's own prompt after the first useful moment; the iPhone guide, because Safari allows push only from the home screen; the warning inside Discord's in-app browser; the splash from the theme (U5, L5, E3, E4).

**On main: left.** No manifest endpoint, no hub service worker and no guide. The theme's icons exist (`modules/theming/src/theme.ts:29`). Installing needs https, so real phones wait for #51 (E15).

*Replaced by the plan's drawings ([package 5](#the-packages)); kept for the record.*

![Install guide](track-app/05-install-guide.svg)

### Alerts (guest, member)
Per-topic switches on this phone; for a member, push and Discord DM per topic and part, the DM fallback and followed games; the blocked state (U3, U6, D9).

**On main: left as a page; the API is built** (`/api/notify/me`, follows, subscriptions). Game follows are made on the Games pages (#1294), not here. Since 0032 "this phone" reads "this device": a PC browser subscribes the same way.

*Replaced by the plan's drawings ([package 4](#the-packages)); kept for the record.*

![Alerts](track-app/06-alerts.svg)

### Notifications (everyone)
The lock screen (only an id travels through the push service; the details load from Notify), the inbox with "held" and "not pushed" tags, the page a tap opens, the generic text off-site in `venue_only` (L2, L4, E6, O3).

**On main: the server side is built** (the id-only payload, `held` and capped rows, the inbox API). The service worker's push handler and the inbox page are left.

![Notifications](track-app/07-notifications.svg)

### Signing in and joining (guest → member)
Sign in with Discord from any page that needs it; one tap to join at the venue or with the event's link; the guest subscription is claimed; the refusal when neither applies (U8, E5).

**On main: sign-in is built, joining is left.** Pages send people to `/admin/sign-in?next=` and back. The claim exists (`subscriptions.py:300`). Joining waits for #150's API. Play already links a `/notify/join` that nothing serves. The installed app's round trip waits for #52.

![Sign in and join](track-app/08-flow-sign-in-join.svg)

### More, and module pages in the frame (member)
You, your event, the doors to Privacy, the install guide and Organiser tools; the tournament's and pizza's own pages inside the hub's frame (L2, D2, U13).

**On main: half built.** D2 A is how main works: Food, Tournament and Games draw their own pages on their own paths. But each has its own bar, in two shapes (#1281, L12). More is a popover in the Games and Food bars (Food, Play, Privacy, Sign in or out), not a page. There is no Organiser tools door; the front door's "Crew & organisers" card leads to `/admin/`.

*Replaced by the plan's drawings ([package 1](#the-packages)); kept for the record.*

![More](track-app/09-more.svg)

### Check-in (member)
The door screen's rotating code scanned in the hub or by the camera; the done page with the venue's Wi-Fi (every member's, check-in or not); a match check-in where a session has it on (U9, D10, E8).

**On main: built without the frame.** The camera opens `/notify/check-in` with every state and the Wi-Fi on its done page (#227, #441). The hub's scanner is left. The match check-in is overtaken: tournament check-in is presence in the lobby, so it is always off ([tournament.md](../../contracts/tournament.md)). E8 is overtaken: the presence opt-out went (#882).

![Check-in](track-app/10-check-in.svg)

### Play (member, guest)
Now playing by game with names for members and counts for guests, who is in voice with a link into Discord, one game's page and its follow (U10, D11, E9, P3).

**On main: the slot is taken by another Play.** `/notify/play` (#948) is the player's page: matches, sessions and where to go. One game's page and its follow live in Games (`/games/{id}`). "Now playing" with names waits for the bot's named reads (#853, contract only). Where who-plays-what lives now is P12.

![Play](track-app/11-play.svg)

### Your match is called (player)
The urgent push through quiet hours and the cap, the match page in the hub's frame with the lobby id, the match in play; scores stay manual (P4).

**On main: the push is built, the page half built.** `tournament.match.called` is urgent and opens `/notify/play` (`modules/tournament/src/topic.ts:74-82`). Play pins "where to go" with the room. The match page and the lobby id for the player are left (step 7's issue "the player's pages in the hub's frame").

![Match called](track-app/12-flow-match-called.svg)

### The privacy centre (member)
What the event keeps per module, the presence opt-out, download, delete at this event with a hold, leave, delete the account (U11, U12, D12, D13, E10, O5, P6).

**On main: the module side is built, the page is left.** Five modules serve export and delete (What is built). `/notify/privacy` is text only. The presence opt-out is gone (#882); the page offers no name option (0034). Leave and account deletion wait for #150.

![Privacy centre](track-app/13-privacy-centre.svg)

![Privacy data flow](track-app/14-flow-privacy-data.svg)

### Organisers from anywhere (organiser, crew)
The Organiser tools door by rights, the organiser shell's phone pages, the refusal off-site while `admin_access` is `restricted`, and the access settings in plain words (U13, U14, D15, P7).

**On main: the switch and refusal are built** (`check_admin_access`, the refusal page `ui_views.py:163`, admin's access page; the default is now `internet`). The hub's door and the plain-words summary are left. The crew spotlight is Moments' (`POST /api/moments/spotlight`).

![Organiser access](track-app/15-organiser-access.svg)

### Memories (member, after the event)
The opt-in switch that exists today, a recap after the event, and the open problem of who is in a photo (P6).

**On main: left.** `memories_opt_in` exists only as a default (`users.py:35`). No API serves it and nothing reads it.

![Memories](track-app/16-memories.svg)

### States (everyone)
Offline, pages closed, venue only, before the start, after the event, a module down (E1, E2, E14, D4).

**On main: half built.** The front door has its draft, closed, archived and module-off states (`modules/notify/README.md`, front door). There is no offline state: the hub has no service worker.

![States](track-app/17-states.svg)

### The next event (regulars)
Why an installed hub dies with its event's hostname, and three ways out (D4).

**On main: unchanged.** Archiving still deletes every subscription (`lifecycle.py`), and series are a plain column until #150.

![Next event](track-app/18-flow-next-event.svg)

### The hub's map
Tabs, pages and paths under `/notify/`, what each reads, the pages without a tab, and what changes in what exists (D1, D3).

**Redrawn against main.** The home is `/`, not `/notify/`. Games, Food and Tournament have their own paths. What is built and what is proposed are told apart (D21, D22, L12).

![Hub map](track-app/19-hub-map.svg)

### Every mockup
Kept as drawn, except 19. Since the [plan](#plan), 03, 04, 05, 06 and 09 are **replaced** by its drawings, not redrawn: they stay for the record. The column "Main now" says where main differs from what a mockup draws. The mockup still stands as the proposal for the session.

| # | File | Shows | Main now |
|---|---|---|---|
| 01 | [01-directions.svg](track-app/01-directions.svg) | The three directions side by side | Main grew along C: a guest front door, module pages on their own paths |
| 02 | [02-flow-qr-handoff.svg](track-app/02-flow-qr-handoff.svg) | From the hall screen's QR to alerts on, as a guest | The QR lands on the front door at `/`. No alerts card yet |
| 03 | [03-now.svg](track-app/03-now.svg) | Now for a guest, a member and at night | The front door is a poster with one card, not this layout (L13). **Replaced** by the plan's drawings (now-390, guest-390, now-1280; [Plan](#drawings)) |
| 04 | [04-schedule.svg](track-app/04-schedule.svg) | The run of show, one item with Follow, the filter | No attendee page yet. **Replaced** by the plan's drawings (sched-390, item-390, sched-1280; [Plan](#drawings)) |
| 05 | [05-install-guide.svg](track-app/05-install-guide.svg) | Installing on Android, iPhone, inside Discord, and the splash | Not built. The laptop panel's "get it on your phone" is overtaken by 0032 (L9). **Replaced** by the plan's drawings (icon-390, ios-390; [Plan](#drawings)) |
| 06 | [06-alerts.svg](track-app/06-alerts.svg) | Alerts for a guest and a member, follows, blocked | Not built. Game follows are made on the Games pages. **Replaced** by the plan's drawings (ask-390, bell-390, bell-1280; [Plan](#drawings)) |
| 07 | [07-notifications.svg](track-app/07-notifications.svg) | Lock screen, inbox, a tap's page, off-site generic text | Server side built, no inbox page |
| 08 | [08-flow-sign-in-join.svg](track-app/08-flow-sign-in-join.svg) | Sign in with Discord and join, and the refusal | Sign-in built (admin's round trip). Join waits for #150 |
| 09 | [09-more.svg](track-app/09-more.svg) | More, my matches and my order inside the frame | Its tab bar differs from main's three bars (#1281, L12). More is a popover on main. **Replaced** by the plan's drawings (more-390; [Plan](#drawings)) |
| 10 | [10-check-in.svg](track-app/10-check-in.svg) | Check-in in the hub, done, match check-in | The check-in page is built without the frame. The match check-in and the presence opt-out panel are overtaken |
| 11 | [11-play.svg](track-app/11-play.svg) | Play for a member, one game, Play for a guest | Main's Play is the tournament player's page. One game's page is in Games (P12) |
| 12 | [12-flow-match-called.svg](track-app/12-flow-match-called.svg) | Your match is called, from push to the desk | The urgent push is built and opens Play. No match page or lobby id for the player |
| 13 | [13-privacy-centre.svg](track-app/13-privacy-centre.svg) | The privacy centre, controls, download, delete | The presence opt-out switch is overtaken (#882). The rest is not built |
| 14 | [14-flow-privacy-data.svg](track-app/14-flow-privacy-data.svg) | Export, delete, leave across modules; retention; guests | Export and delete are served by five modules. Leave and account deletion wait for #150 |
| 15 | [15-organiser-access.svg](track-app/15-organiser-access.svg) | The organiser door, the shell, the refusal, the access settings | The switch, the refusal and the access page are built. The default is now `internet` |
| 16 | [16-memories.svg](track-app/16-memories.svg) | Memories: the switch, a recap, tagging | Not built |
| 17 | [17-states.svg](track-app/17-states.svg) | Six states when the normal page cannot show | The front door has the closed, draft and archived states; no offline state |
| 18 | [18-flow-next-event.svg](track-app/18-flow-next-event.svg) | The installed hub and the next event: A, B, C | Unchanged |
| 19 | [19-hub-map.svg](track-app/19-hub-map.svg) | Tabs, pages, paths and their sources | **Redrawn** against main: what is built and what is proposed |

## Port, drop or invent
The verdicts follow [0020](../decisions/0020-best-of-old-freely-new.md). The legacy had no hub, so most of the track is new; what the legacy teaches is mostly what not to do. The column "On main" was added on 2026-12-19.

### Port as is
| Legacy or existing | Into | Why | On main |
|---|---|---|---|
| In-page dialogs instead of native `confirm` and `prompt`, because phones block those (mini-tourney P13) | Every hub page | A proven rule; the platform already follows it (N1) | Followed: the hub pages built so far use none |
| The check-in page and its states (#441, design sheet 7) | The hub's check-in, in the frame (D10) | Built, accepted and tested; it keeps working without scripts | Built. Not in a frame yet |
| Notify's hub reads (`hub.py`: venue info and now and next with the person's cookie) | Now and the done page | Already reads the right sources the right way | Built, and grown: it also reads the tournament's `me/*` for Play (`hub.py:89`) |

### Port with changes
| Legacy | Change | Why | On main |
|---|---|---|---|
| The public tournament schedule with "Next up" and a details view (signup site T1) | The hub's Schedule over the agenda, for the whole event, with one item's page | The agenda is now the one run of show (0022) | Left. The agenda's reads exist; the tournament has My sessions and standings |
| Pizza and tournament pages reached by `?token=` links from Discord (P2, T4) | Module pages in the hub's frame, reached by sign-in, For you and notifications (#119, step 7) | Token links in URLs are dropped (0010); one frame instead of five sites (N8) | Built, but with a bar each (#1281). Sign-in replaced the tokens |
| Bot DM reminders, fixed and without opt-out | Notify's topics with per-person channels; the DM as a chosen channel or a fallback | N9: notifications people choose. Built in step 3 | Built |
| The lobby id on a pending match (mini-tourney P8) | Shown on the match page in the hub's frame | The tournament owns it; the hub shows it where the player looks (P4) | Left. The crew sets `lobby_id`; the player's reads give the room only |
| The Theme studio's hub sample (step 3) | The hub's first real look, from the same tokens | One look on the screen, the hub and the studio | The sample is built. The pages use `tokens.css` |

### Drop
| Legacy | Why | On main |
|---|---|---|
| Registration and admin tokens in page URLs, and player rights kept in one browser's storage | Central sign-in and membership replace them (0010, #52, #150) | Done: today's sign-in replaced them. #52 and #150 are still open |
| Five separate sites for one event | One hub per event (N8) | Half: one hostname and one front door, but three bars (#1281) |
| The `/notify/` redirect to the admin topic list | The hub takes the address the screens already print | Done another way: `/notify/` redirects to the front door at `/` (D21) |
| Polls | Dropped by 0010; P9 keeps them out of this track | Unchanged |

### Invent
| New | Where | Why | On main |
|---|---|---|---|
| The guest hub: Now, Schedule, alerts without an account | Notify's pages | 0022's guest rule | Half: the front door works for guests. Schedule and alerts are left |
| The pre-prompt, the install guide per phone, the in-app browser warning | The hub | Push that people accept and keep (U4, U5, E3, E4) | Left |
| One frame for every module's attendee pages, with a PWA scope over the hostname | `packages/ui` and the hub | One app, many owners (D2, D3) | Left. Three module copies, no manifest (L12, D22) |
| For you from a shared `me/summary` convention | contracts/README.md, each module | New modules appear with no hub change (D18) | Half: the tournament serves `me/summary` and Play reads it. There is no convention; pizza waits for D18 |
| Following run-of-show items (any number since the [plan](#plan)) | Notify and the agenda's registration | The product owner's decision of 2026-11-14 (D7), without its limit since 2026-12-24 | Left. Follows with push are built for games |
| The privacy centre and self-service account deletion | The hub; tenants | N13; tenants.md hands self-service deletion to the hub (D12) | Left. Five modules serve export and delete |
| A hostname that follows the series to its next event | Tenants | The installed hub survives to the next event (D4) | Left. Series wait for #150 |
| Reactions from the hub | Moments, Screen, the hub | Step 4 handed them here (P5) | Left. Moments reserves the class |
| A personal recap after the event | The hub, from the modules' own records | Memories without new storage (P6) | Left |
| Lost-token recovery by proof of possession | Notify | A guest who cleared their storage can manage alerts again (E12) | Left |

## Proposed issue changes
For the lead to apply after the session. Each issue assumes the recommendation of the questions it names. The epic's six planned items (A1–A6) still have no issues, so each is written here as the issue it would become. Every contract change named is additive and ships in the package of the code that uses it ([0029](../decisions/0029-additive-contracts-ship-with-consumers.md)); none is breaking.

**Marks (2026-12-19, main at 105e2eb3):** **[done]** main already has it, so the issue drops the line. **[overtaken]** main or a later decision changed the ground, and the line goes or is rewritten as said. **[half]** part is built. **[left]** nothing yet. Each issue opens with its state.

### A1 · the hub shell (rewrite; normal)
`feat(notify): the hub shell: Now, Schedule, install and the screen's handoff`

**State: half built.** The front door (#750) is the shell's guest home today, and the screens' QR reaches it. The frame, the manifest, the worker, Now's full layout and Schedule are left.
- **[overtaken]** "The hub takes `/notify/`": `/notify/` already redirects to the front door at `/` (`deploy/Caddyfile:160-166`), and the topic list is at `/notify/admin/topics`. The open part is the hub's home path and the route map (D21).
- **[left]** The manifest from the theme (theming.md, The phone hub) with scope `/` and the start URL from D21. A service worker for push and the offline pages (D3, D19), living beside admin's worker at scope `/` (D22).
- **[half]** Now: agenda now and Moments' announcements are **[done]** on the front door (#780). Screen's now as text, the venue facts by audience, For you and the quiet-hours card are **[left]** (D5, D6, D16, D17, L13). Schedule, one item's page and More are **[left]**. The install guide and venue info are under More.
- **[left]** **Following one item** (decided 2026-11-14; *plan: any number of items, D7*): the `schedule` topic's personal entity part and the Follow button, members only (D7). Contract: notify.md and the agenda's registration. The follows API and push for entities are **[done]** (#1294 uses them for games).
- **[left, sharpened]** The frame's markup in `packages/ui`: **one hub bar on every hub page** (#1281). It replaces the three bars of Games, Food and Tournament, and it carries Games as the third tab (the Games plan's U1 B) (D2, L2, L12). The frame is laid out for both widths (0032).
- **[left]** The route map in notify.md (additive), which also replaces "a static PWA served by Notify under `/notify/`" with what is built. `?zone=` on the hub QR (screen.md, additive) if D5 is A.
- **[half]** The states of mockup 17: the front door has its closed, draft and archived ones. The page-weight budget (O1) is left. **[overtaken]** "phone screenshots of every page" (O9) is now both widths, 390 and 1280 px (0032). The front door's shots already have both.

### A2 · alerts in the hub (rewrite; normal)
`feat(notify): alerts in the hub: subscribe, choose, inbox`

**State: backend built, phone side left.** The backend exists (Notify, step 3); this is the browser's side, on a phone or a PC (0032).
- **[left]** The pre-prompt and the browser's permission, the guest subscription and its token in the browser, and the claim on sign-in (U3, U4, D20). The subscribe and claim APIs are **[done]**.
- **[left]** The alerts page (per topic and part; push and DM for members; the DM fallback; followed games, which the Games pages already make), the inbox with its tags and the badge (U6, L4, D9).
- **[left]** The service worker's push handler: load the details, show the topic's generic text when it cannot (E6), open the notification's page.
- **[left]** The iPhone install gate and the in-app browser warning (E3, E4). The guest privacy page (U12).
- **[left]** Lost-token recovery by proof of possession (E12). Contract: notify.md, Web Push.
- **[left]** The fan-out test at 2,000 subscriptions with a fake push service (O3). `modules/notify/tests/fakepush.py` is a start.

### A3 · the signed-in hub (rewrite; high)
`feat(notify): the signed-in hub: join, For you, personal alerts and check-in`

**State: mostly waits for Go public.** High: it carries the sign-in round trip inside an installed app and the join flow (sessions, membership).
- **[left]** Blocked by #52 (its PWA round-trip criterion, tested on iOS and Android first, E5) and #150 (membership and the join code). Both are open.
- **[left]** The join page and joining at the venue, as an offer (U8, mockup 08). Play already links `/notify/join` (`play_views.py:49`), which nothing serves until this issue (D21 places it).
- **[half]** For you on Now from `GET /api/<module>/me/summary` (D18). The tournament serves it **[done]**, and Play reads it. Pizza's waits for D18. Notify's check-in card and the convention in contracts/README.md are left. "Notify's check-in is its first card" stands.
- **[left]** Check-in in the frame and the hub's scanner. **[overtaken]** "the presence opt-out's message (E8, with #294)": the opt-out went (#882), so E8 and #294 have nothing left to do.
- **[left]** The Organiser tools door by rights (U13) and the access summary in plain words (D15). The `admin_access` switch it describes is **[done]** (P7).

### A4 · Play (keep, sharpen; normal)
`feat(notify): Play: now playing, voice and followed games`

**State: overtaken in name; its content moves (P12).** `/notify/play` was built by #948 as the tournament player's page. One game's page and its follow are **[done]** in Games (#1267, #1294). What is left of A4 is "who plays what" and "who is in voice".
- **[left]** Blocked by the bot's named reads (#853, contract only: `GET /api/bot/presence/playing` and `/voice`). **[done]** The games catalogue and follows (the Games track).
- **[left]** Names for members and counts for guests (U10; names are public, 0034). The Games page's "Playing now" already waits for the same read (`modules/games/src/person.ts:132`). Voice channel links (D11).
- **[overtaken]** "the presence opt-out note (E9)": there is no opt-out (#882).

### A5 · the privacy centre (keep, rewrite; high)
`feat(notify): the privacy centre: see, download, delete, leave`

**State: the modules' side is built, the page and tenants' side are left.**
- **[left]** Before the dress rehearsal (step 15, O5); after A3.
- **[half]** What each module keeps (every `me/export`): five modules serve export and delete **[done]**. Games, the bot, the agenda and screen keep nothing personal to export (Games' follows are Notify's). The page, one download made in the browser (D13), delete at this event with a hold (U11), leave (D14, waits for #150) and the retention dates (L7, `personal_anonymise_at` waits for #150) are left. **[overtaken]** the presence opt-out (#882). **[overtaken]** a name option: there is none (0034).
- **[left]** **Self-service account deletion:** `DELETE /api/tenants/me`, refused for the last admin of an event (D12, E11). Contract and code in tenants, in this package. It needs tenants' users (#150). Bot, games, moments and pizza already handle `tenants.user.deleted` **[done]**.
- **[left]** It shows the memories switch only once something reads it (P6).

### A6 · memories (narrow; normal)
`feat(notify): your event: a personal recap after the event`

**State: left.**
- **[left]** A recap from the person's own records (matches, results, orders) for a member, after the event and until its anonymisation (P6 B). **[overtaken]** check-in in the recap: tournament check-in is always off, and arrival check-ins are presence data, deleted 30 days after archiving.
- **[left]** Photos with tagging go to "Not scheduled yet" with a `Roadmap note:`.

### New · reactions from the hub (normal)
`feat(moments): reactions from the hub`

**State: left.** Moments reserves the class (`modules/moments/src/arbiter.ts:17`).
- **[left]** Moments' reactions API: the fixed set, one every 10 s per member, off in a quiet scene, the crew switch (U7, P5). Contract: moments.md.
- **[left]** The drawing on the screen as step 4's [mockup 15](step-4-moments/15-reactions.svg) has it.
- **[left]** The buttons on Now's "On the big screen" card.
- **[half]** Blocked by A3 (members) and step 4's engine (#112). The engine is **[done]** (#112 closed). The members wait for #150, or for the seam (P11).

### New, if D4 is B · a series hostname (high)
`feat(tenants): a series hostname that follows the current event`

**State: left; waits for #150's series.**
- A series may hold a lasting hostname, and the superadmin moves it to the new event at clone. The old event keeps its own hostname. Contract: tenants.md (additive). High: tenancy.
- The hub subscribes again silently on its first open in the new event and offers only new topics. Its home is the lead's call: this step or the Go-public track.

### Existing issues
- **#119** (pizza's attendee pages, step 5): **[done]**, closed. Food is drawn by pizza with its own bar Now · Food · More and a desktop layout. What is left moves to A1's one hub bar (#1281), and pizza's `me/summary` card comes with D18.
- **#52** (central sign-in): keep, open. Its "works from an installed PWA" criterion is A3's first dependency (E5).
- **#150** (users, members, privacy flags): keep, open. A3, A5 and the series hostname depend on it. Until it lands every module counts every session as a member (#1298, P11).
- **#294** (no check-ins for presence opt-outs): **[overtaken]**. #882 removed `presence_opt_out` from tenants.md, so the issue has no flag to read. The lead closes it or rewrites it.
- **#853** (the bot's named live state): keep, open. A4's who-plays-what and the Games page's "Playing now" wait for it. Its opt-out filter is **[overtaken]** (#882, 0034): the named reads list everyone.
- **#112** (step 4's engine and crew remote): **[done]**, closed. The crew spotlight is Moments' (`POST /api/moments/spotlight`), so U14 stands.
- **#1281** (the follow-ups list): its hub bar line becomes A1's "one hub bar" (L12).

## The Go-public split
The roadmap starts step 11 after Go public's HTTPS and sign-in (#51, #52; [roadmap](../roadmap.md#11-phone-app)). Changing that start is #1307's call, not this pack's. *Plan (2026-12-24): the first part is built before Go public ([Plan](#plan)).* This is what each part needs, so the session and #1307 can decide (P2, P11).

**Waits for Go public:**
- **#52, central sign-in:** the sign-in round trip inside an installed app (E5), so A3 as a whole.
- **#150, members and tenants' users:**
  - the join page and joining at the venue (A3);
  - real membership for everything members-only: the Wi-Fi password, names, game notes, follows and For you. They work today on the seam, which counts every session (#1298);
  - leave (D14), self-service account deletion (D12, E11) and the privacy flags' page (`GET`/`PUT /api/tenants/me/privacy`);
  - `personal_anonymise_at` for the retention dates (L7);
  - series and their lasting hostname (D4 B).
- **#853, the bot's named reads:** who plays what and who is in voice (A4, D11), and the Games page's "Playing now".
- **#51, HTTPS:** a service worker, push and install need a secure context, so real devices on the event's hostname get alerts and the installed app only once it is on https. The IP-mode test stack serves plain http (E15).

**Can be built before:**
- **The one hub bar and the frame** in `packages/ui`, for both widths, replacing the three module bars (#1281, L12).
- **Now and Schedule:** Now from the front door (L13), Screen's now as text, venue facts, the quiet-hours card, the zone from the QR (D5). Schedule and one item's page come from the agenda's reads, which exist.
- **Following one item** (D7; *plan: any number of items*). It is members-only, on the seam as game follows are today (P11).
- **Alerts:** the manifest, the hub's service worker beside admin's (D22), the pre-prompt, the alerts page, the inbox page, the guest subscription and token, and lost-token recovery (E12). All of it can be built and tested on `localhost`, which browsers treat as secure (CI's browser tests run there). Real phones use it after #51.
- **For you** from `me/summary`, on the seam as Play does today (D18, P11).
- **The privacy centre's module part:** each module's export and delete in one page, and the guest's own subscription delete (U12). Leave, account deletion and the flags join after #150.
- **Reactions** (Moments' side and the screen's drawing), members-only on the seam (P11).
- **The Organiser tools door and the access summary** (U13, D15): rights and `admin_access` exist.
- **The recap** (A6), from the modules' own records.

### Order (a sketch for the planner)
Revised on 2026-12-19 for main.
1. A1 and A2 as one package (normal), with the one hub bar (#1281) first in it. It needs nothing from Go public to build (P10), and real devices get push after #51.
2. A3 (high), once #52 and #150 merge, then A5 (high), before step 15. Related high-risk issues of one area may share one package if the two stay under about 10,000 changed lines (AGENTS.md, Package plan). A5's module part may go earlier with A1 and A2 if P11 is A.
3. Reactions, once members exist (A3, or the seam if P11 is A). Step 4's engine is built.
4. A4's who-plays-what, once #853 lands (P12).
5. A6 the recap, last.
6. The series hostname, if D4 is B, wherever the lead places it. The hub's re-subscribe follows it.

**Proposed exit criteria** (P8), updated for 0032: on the demo stack, a guest scans the Pulse's QR, sees now and next, turns on alerts on a phone or a PC browser and gets a delay's push within 10 s. A member joins with the link, follows an item, checks in and gets an urgent push during quiet hours. Export and delete work across every module the demo runs. The 2,000-subscription fan-out passes. Every hub page has its shots at 390 and 1280 px, with the one hub bar.

## Open questions
All of them are in the [question bank](track-app/questions.md), each now marked against main. **Decide first:**
- L1 (the direction; main grew along C);
- D1 (who serves the hub);
- D21 (the hub's home and paths, new);
- L12 (one hub bar, new);
- D4 (the next event);
- P1 (the issue set);
- P2 (the order) with P11 (building on the membership seam, new);
- P12 (where who-plays-what lives, new);
- U7 (who sends reactions);
- D12 (self-service account deletion);
- P6 (memories).

**Answered or overtaken since the pack** (each is marked with its source in the bank):
- by main: D2, D16, E2, P4, P7 and U14;
- by records and plans: L9 and O9 (0032), U15 (admin.md's `language`) and part of L2 (the Games plan's U1 B);
- E8, E9 and mockup 13's presence switch, overtaken by #882;
- O7, mostly built (#782).
