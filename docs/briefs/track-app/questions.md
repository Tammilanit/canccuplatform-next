# App track question bank

Every open question the research for [the App track brief](../track-app.md) found, grouped by theme, each with its options and a recommendation, for the product owner's brainstorming session (#171). IDs are stable, so the session can answer "D4: B" and the mockups can point here.

## Answered (2026-12-24)
The product owner answered the questions on 2026-12-24 (#1560), for the step's first part. Each question now ends with an **Answered** line; the options, recommendations and **Main** lines above it stay as written, for the record. The decisions and the packages are in [the brief's plan](../track-app.md#plan).
- **Asked anew** on a decision page in plainer words, with new options and drawings, each recorded under its question as the product owner saw it: P10, L13, L2, D7, U4, U3, L3 and L11.
- **The answers:** P10 A, L13 A, L2 A, D7 A with the product owner's note (no limit on followed items), U4 A, U3 A, L3 A, L11 B; U10 C (guests may see names too, once the bot sends them); every other question as recommended, or settled by main. The ones marked **Later part** wait until after Go public.
- **The first part's packages:** #1555 one menu everywhere, #1556 Schedule and following, #1557 Now, #1558 alerts, #1559 the app on the phone. An answer names the package that builds it.

**Refreshed against main at 105e2eb31f4c3abf05959e4f7879b2eaea4c7294** (2026-12-19, #1309). Each question ends with a **Main (2026-12-19)** line:
- **answered** or **overtaken**, with where;
- **open**, with what main has that bears on it.

Seven questions are new, each saying why main raised it: L12, L13, D21, D22, E15, P11 and P12. The bank now holds 86 questions.

The themes: **U** who uses it and how · **L** look and feel · **D** data and integrations · **E** edge cases and failure · **O** operations and scale · **P** plan and scope.

**Decide first** (they change the most): L1 (the direction), D1 (who serves the hub), D21 (the hub's home and paths), L12 (one hub bar), D4 (the next event), P1 (the issue set), P2 (the order) with P11 (the membership seam), P12 (who plays what), U7 (reactions: who sends), D12 (self-service account deletion), P6 (memories).

**Already decided by the product owner** (2026-11-14, on #160), so not asked again: the Wi-Fi password is shown to **members**, check-in or not; an attendee can **follow one run-of-show item** (D7 asks only how). *Since 2026-12-24 (D7's note): any number of items.* Polls stay open for the product owner; P9 asks only whether this track builds them.

**Answered or overtaken since the pack** (marked in place):
- by main: D2, D16, E2, P4, P7, U14;
- by records and plans: L9 and O9 ([0032](../../decisions/0032-hub-equal-on-pc-and-phone.md)), U15 (admin.md's `language`), part of L2 (the Games plan's U1 B);
- E8 and E9, overtaken by #882;
- O7, mostly built (#782).

A question marked **contract** needs a contract change if the recommendation is taken. Every such change in this bank is additive, so it ships in the package whose code uses it ([0029](../../decisions/0029-additive-contracts-ship-with-consumers.md)); none is breaking.

## U · Who uses it and how

### U1. Who is the hub for first?
- **A.** Guests: every page that the contracts let a guest read works without signing in; signing in adds to it.
- **B.** Members: the hub starts at sign-in.
- **C.** Organisers: the hub is mainly a phone admin.
- **Recommendation: A.** 0022: "guests get event-wide notifications without signing in". Most people who scan a hall screen will never sign in, and they should still get the event in their pocket ([mockup 02](02-flow-qr-handoff.svg)).
- **Main (2026-12-19):** open. Main follows A: the front door at `/` works without sign-in (`modules/notify/src/lanstage_notify/front_door.py`).
- **Answered (2026-12-24, #1560):** **A**, as recommended: everything a guest may see works without signing in (#1557, #1558).

### U2. What does a guest see?
- **A.** Now (public items, the zone's screen as text, the latest announcement), Schedule (public items), venue facts a guest may see, alerts on event-wide topics, Play as counts.
- **B.** A without Play.
- **C.** Now only.
- **Recommendation: A.** Everything here is already public on the screens; the hub repeats it in the person's hand ([mockup 03](03-now.svg)). All of it follows the info-page mode ([tenants.md](../../../contracts/tenants.md#info-page-mode)).
- **Main (2026-12-19):** open. A guest reads now and next, Moments' live announcements and the Food, Play and Games cards on the front door. Games shows a guest the counts and a sign-in card for the star. Main's Play is the tournament's page and asks a guest to sign in. Who plays what moves to P12.
- **Answered (2026-12-24, #1560):** **A**, as recommended: now, the schedule, the games with their counts, and alerts for the whole event (#1556, #1557, #1558).

### U3. Which topics is a guest offered, and which are on by default?
- **A.** The event's enabled topics with an event-wide part, with the registrations' defaults (Schedule and Announcements on; Food and Tournament off).
- **B.** A new per-event setting for each topic's default.
- **C.** All off until the guest picks.
- **Recommendation: A.** No new setting: an organiser who does not want a topic disables it ([notify.md](../../../contracts/notify.md#per-event-configuration)). Personal topics wait for sign-in.
- **Main (2026-12-19):** open. There is no subscribe UI yet. The topics' defaults are in the registrations.
- *Asked anew on the decision page (2026-12-24), as the product owner saw it:*
  > **U3. The bell page, and what is on from the start**
  > - **A.** News first, the switches below. On from the start: schedule changes, crew messages and your own things. Off: a new pizza order and a tournament sign-up.
  > - **B.** The same, but everything is on from the start.
  > - **C.** Everything is off until each person picks.
  > - **Recommendation: A.** People keep alerts on when each one matters to them. The page also says how many can come and when it's quiet. An alert that was held back still shows in the news.
- **Answered (2026-12-24, #1560):** **A**, on the question as asked anew above: news first, the switches below; on from the start Schedule, From the crew and Your own things; off Food (a new order) and Tournament (a sign-up opens) (#1558).

### U4. How does the hub ask for push permission?
- **A.** Our own card first ("Get alerts for this event"), then a short sheet that says what comes and how often, and only on "Turn on alerts" the browser's prompt.
- **B.** The browser's prompt on arrival.
- **C.** Only from the Alerts tab.
- **Recommendation: A.** A browser's "Block" is final for the site, and a prompt on arrival is the most refused moment there is. Our sheet costs nothing when the answer is "Not now" ([mockup 02](02-flow-qr-handoff.svg)).
- **Main (2026-12-19):** open. Nothing asks for permission yet.
- *Asked anew on the decision page (2026-12-24), as the product owner saw it:*
  > **U4. How do we ask people to turn on alerts?**
  > The browser itself asks only once. If somebody says no there, we can't ask again.
  > - **A.** One card on Now, then our own short question, and only after "Turn on alerts" the browser's. On an iPhone our steps for the home screen come first, because alerts don't work there without it.
  > - **B.** The browser's question as soon as the page opens.
  > - **C.** Never ask; people find it behind the bell.
  > - **Recommendation: A.** "Not now" costs nothing, and the card doesn't come back that day. After alerts are on, an Android phone is also offered the app.
- **Answered (2026-12-24, #1560):** **A**, on the question as asked anew above: one card on Now, then our own short question, and only after its "Turn on alerts" the browser's; "Not now" keeps the card away that day; on an iPhone the steps for the home screen come first (#1558, #1559).

### U5. When does the hub offer to be installed?
- **A.** After the first useful moment (alerts turned on, or a second visit), plus the guide under More; on an iPhone the guide comes when the person asks for alerts (E3).
- **B.** On arrival.
- **C.** Never by itself; only under More.
- **Recommendation: A** ([mockup 05](05-install-guide.svg)).
- **Main (2026-12-19):** open. Since 0032 the offer is for a phone. A PC browser can subscribe without installing.
- **Answered (2026-12-24, #1560):** **A**, as recommended: after alerts are turned on or on a second visit, and always under More (#1559).

### U6. Do people see the hourly cap and quiet hours?
- **A.** One line in the alerts sheet ("at most 6 an hour, held during quiet hours"), quiet hours on Now while they run, and tags in the inbox ("Held: quiet hours", "Not pushed: limit").
- **B.** Hidden: the rules just apply.
- **C.** A page that explains them.
- **Recommendation: A.** People trust alerts they can predict, and the inbox tags explain a missing push before anyone asks ([mockup 07](07-notifications.svg)).
- **Main (2026-12-19):** open. The server side marks `held` and capped rows (`modules/notify/README.md`, Delivery, Quiet hours).
- **Answered (2026-12-24, #1560):** **A**, as recommended: one line on the bell page, a small mark on held news (#1558), and a quiet-hours box on Now at night (#1557).

### U7. Reactions from the hub: who may send them?
Step 4 left reactions to this track: the hub sends them and the track builds both sides ([step 4 P4 B](../step-4-moments/questions.md#p4-reactions-step-4-or-the-app-track)). Step 4's [mockup 15](../step-4-moments/15-reactions.svg) asked whether a guest with a check-in may send.
- **A.** Members only, rate-limited per user (one every 10 s), shown on screen without a name.
- **B.** Anyone at the venue, guests included.
- **C.** Anyone, anywhere.
- **Recommendation: A.** A guest has no identity, and everyone at the venue shares its few public addresses, so a guest cannot be rate-limited fairly; a guest cannot check in either (check-in needs a member). Members are the people actually in the room. **Contract** (moments.md: the reactions API).
- **Main (2026-12-19):** open. Members are the seam until #150 (P11).
- **Answered (2026-12-24, #1560):** **A**, as recommended. Later part, after Go public ([the plan](../track-app.md#later-parts-after-go-public)).

### U8. Is joining the event a wall?
- **A.** An offer: guest pages stay; the hub offers to join where attendee data is needed (For you, the Wi-Fi password, personal alerts, check-in).
- **B.** Signing in and joining are needed to use the hub at all.
- **Recommendation: A.** 0027: membership gates attendee data, not the hub; check-in is never a gate ([mockup 08](08-flow-sign-in-join.svg)).
- **Main (2026-12-19):** open. Main follows A: Play and Games offer sign-in and joining and never wall a page. Play's join link leads to `/notify/join`, which nothing serves yet (D21).
- **Answered (2026-12-24, #1560):** **A**, as recommended. Later part, after Go public ([the plan](../track-app.md#later-parts-after-go-public)).

### U9. How does a member start a check-in?
- **A.** By scanning the door screen's code with the phone's camera or the hub's scanner (under More and on the check-in page); the hub never nags.
- **B.** A "Check in" card on Now until the member has checked in.
- **C.** Both.
- **Recommendation: A.** Check-in is never mandatory (0027), and a card on Now would make it look required. An organiser who wants it puts the code at the door ([mockup 10](10-check-in.svg)).
- **Main (2026-12-19):** open. The check-in page is built (#227, #441). There is no hub scanner.
- **Answered (2026-12-24, #1560):** **A**, as recommended: people scan the door's code, and the app never nags about it. Later part, after Go public ([the plan](../track-app.md#later-parts-after-go-public)).

### U10. Is Play for members only?
- **A.** Guests see counts per game (as the screens show) and a sign-in prompt; members see the names, voice channels and follows.
- **B.** Play is hidden for guests.
- **C.** Names for everyone.
- **Recommendation: A.** C is ruled out: [bot.md](../../../contracts/bot.md) gives a guest 401 for the names ([mockup 11](11-play.svg)).
- **Main (2026-12-19):** open; the reason changed. Names are public ([0034](../../decisions/0034-names-are-public.md)), but [bot.md](../../../contracts/bot.md#who-plays-what) still gives the names to members only (401 for a guest), and Screen names `now_playing` to members only. A stands. Where it lives is P12.
- **Answered (2026-12-24, #1560):** **C**: names for everyone, guests too, once the bot sends them to the hub ([0034](../../decisions/0034-names-are-public.md)). [bot.md](../../../contracts/bot.md#who-plays-what) gives them to members only today and changes with that part (P3, P12). Later part, after Go public ([the plan](../track-app.md#later-parts-after-go-public)).

### U11. How are destructive privacy actions confirmed?
- **A.** A hold to delete (as Moments' emergency), one tap to download, and a clear list of what goes.
- **B.** Typing the event's name.
- **C.** A confirm dialog.
- **Recommendation: A.** No native dialogs on phones (the legacy mini-tourney's lesson, P13), and a hold is hard to do by accident ([mockup 13](13-privacy-centre.svg)).
- **Main (2026-12-19):** open.
- **Answered (2026-12-24, #1560):** **A**, as recommended. Later part, after Go public ([the plan](../track-app.md#later-parts-after-go-public)).

### U12. Does a guest get a privacy page?
- **A.** A short page: what a guest subscription holds (a push address, your topic switches), and "Delete this phone's subscription"; linked from Alerts and More.
- **B.** Only "Turn off all alerts on this phone" in Alerts.
- **Recommendation: A.** It costs one page, and it is the honest answer to "what do you keep about me?" for the person who never signed in ([mockup 14](14-flow-privacy-data.svg)).
- **Main (2026-12-19):** open. A guest's subscription delete exists in the API (`DELETE /api/notify/subscriptions/{id}` with its token).
- **Answered (2026-12-24, #1560):** **A**, as recommended: a short page of what this browser has given us, and one button that deletes it (#1559).

### U13. One installed app for attendees and crew?
- **A.** One app per event hostname; More shows **Organiser tools** to anyone with a right at the event, and it opens the existing organiser phone pages.
- **B.** A separate organiser install (its own manifest, start URL `/admin/`).
- **C.** No door: organisers bookmark admin.
- **Recommendation: A.** Most crew are also attendees; one icon, one set of alerts. The hub builds no second admin ([mockup 15](15-organiser-access.svg)).
- **Main (2026-12-19):** open. Today the front door's "Crew & organisers" card leads everyone to `/admin/`.
- **Answered (2026-12-24, #1560):** **A**, as recommended: one app; the crew sees Organiser tools under More, which opens the pages they have today (#1555).

### U14. Does the hub carry crew actions (announce, spotlight)?
The design guideline gave the App track "the phone side of the crew spotlight" (the lead's comment on #171, [experience-map.md](../../design/experience-map.md#app-track-160--171)); step 4's plan then put the crew remote, the spotlight's four steps included, on the organiser shell's Screens tab (#112).
- **A.** No: Organiser tools (U13) leads to step 4's crew remote; the experience map's line is superseded by the step 4 plan.
- **B.** The hub repeats the crew moments in its own pages.
- **Recommendation: A.** One crew remote, built once, in the organiser shell.
- **Main (2026-12-19):** **answered (A).** #112 is closed, and the crew spotlight is Moments' (`POST /api/moments/spotlight`, `modules/moments/src/routes.ts:184`).
- **Answered (2026-12-24, #1560):** **A**, settled by main (#112): the crew's remote stays on the organiser's pages.

### U15. Which languages does the hub speak?
- **A.** English, as the platform does today (admin's `language` setting is `en`), with every string in one place per module so a language pack can come later.
- **B.** English and Finnish from the start (#119 asks for both on the pizza pages).
- **C.** Language packs for the whole platform first.
- **Recommendation: A**, with a `Roadmap note:` that languages are one platform decision, not a per-module one: #119 and the hub should not differ.
- **Main (2026-12-19):** **answered (A).** [admin.md](../../../contracts/admin.md) settles the event's `language` (`en` or `fi`), English first and Finnish from step 14: one platform decision.
- **Answered (2026-12-24, #1560):** **A**, settled by [admin.md](../../../contracts/admin.md)'s `language`: English first, Finnish in step 14.

## L · Look and feel

### L1. Which direction?
- **A.** The pocket screen: a read-only mirror of the Pulse.
- **B.** The event companion: a signed-in personal app.
- **C.** Guest first, grows with you: one hub at three depths (guest, member, crew door), module pages inside one frame.
- **Recommendation: C** ([brief, Recommended direction](../track-app.md#recommended-direction-guest-first-grows-with-you); [mockup 01](01-directions.svg)).
- **Main (2026-12-19):** open. Main grew along C: a guest front door, module pages on their own paths, Play for the player.
- **Answered (2026-12-24, #1560):** **C**, settled in November: guest first, and it grows with you. It is the plan's direction.

### L2. Which tabs?
- **A.** Now, Schedule, Play, Alerts, More. The inbox sits under Alerts, For you on top of Now, and module pages (food, matches) are reached from For you and More.
- **B.** Now, Schedule, For you, Inbox, More.
- **C.** A tab per module: Now, Schedule, Food, Play, More (#119's "Food tab").
- **Recommendation: A.** The bar must not change with the modules an event runs, and it ends in More (design decision 5). For you on Now puts your own things where you already look ([mockup 09](09-more.svg)).
- **Main (2026-12-19):** **partly answered.** The Games plan took its U1 B: Games is the third tab, after Now and Schedule, and on a phone the rest sit behind "2 more" ([track-games, U1](../track-games/questions.md#u1--where-games-lives-in-the-hub)). Still open: the other tabs (Play, Alerts) and More. Main has three bars (#1281); one bar is L12.
- *Asked anew on the decision page (2026-12-24), as the product owner saw it:*
  > **L2. The menu, and where alerts live**
  > Today Games, Food and Tournament each draw their own menu. One menu takes their place. You settled earlier that Games is third, after Now and Schedule.
  > - **A.** Now, Schedule, Games and More on a phone, with a bell at the top for news and alerts. Food and Play are under More. A PC shows them all in the top row.
  > - **B.** Alerts as a fifth button in the bar, and no bell.
  > - **C.** Food in the bar too, while an order is open.
  > - **Recommendation: A.** Everybody knows a bell with a number, and it is there on every page. Food and matches also come to you on Now when they matter. A module that is switched off never shows in the menu.
- **Answered (2026-12-24, #1560):** **A**, on the question as asked anew above: Now, Schedule, Games and More on a phone, with a bell at the top for news and alerts; Food and Play under More; a PC shows them all in the top row (#1555). Drawing [five-390.png](five-390.png) shows B, which was not taken.

### L3. How lively is the hub?
- **A.** Calm: the screen is the show. The hub uses the event's colours and fonts, moves only when something changes (a delay badge appears, a card updates), and honours reduced motion.
- **B.** It mirrors the screen's energy level (calm, lively, party).
- **C.** A plain utility look without the event's theme.
- **Recommendation: A.** People read the hub in a dark hall at arm's length, often in a hurry ([mockup 03](03-now.svg)).
- **Main (2026-12-19):** open.
- *Asked anew on the decision page (2026-12-24), as the product owner saw it:*
  > **L3. How lively should the app be?**
  > - **A.** The event's look and the games' art. Things move when something changes: a new time, a game getting hot, your match called. No confetti on the phone.
  > - **B.** As A, and the big moments play on the phone too, with confetti, at the same time as on the screens.
  > - **C.** Completely still.
  > - **Recommendation: A.** The show is on the big screen. In your hand you want the answer fast. B could be fun, but it wears the battery and pulls eyes away from the hall.
- **Answered (2026-12-24, #1560):** **A**, on the question as asked anew above: the event's look and the games' art; things move only when something changes; no confetti on the phone (every package).

### L4. The app badge?
- **A.** The unread inbox count on the icon, where the phone supports it.
- **B.** No badge.
- **Recommendation: A.** It is the cheapest way to say "something changed" without a push.
- **Main (2026-12-19):** open.
- **Answered (2026-12-24, #1560):** **A**, as recommended: the number of unread news on the icon, on phones that can show it (#1559).

### L5. The name under the icon?
- **A.** The event's name (shortened to about 12 characters for `short_name`).
- **B.** The series' name (fits D4 B: one icon across events).
- **C.** The platform's name.
- **Recommendation: A**, or **B** if D4 is B ([mockup 05](05-install-guide.svg)).
- **Main (2026-12-19):** open.
- **Answered (2026-12-24, #1560):** **A**, as recommended while D4 waits: the event's name, shortened when it is long (#1559). B, the series' name, comes with D4 B in a later part.

### L6. Whose colours?
- **A.** The event's theme through `/theming/current/tokens.css`, as [theming.md](../../../contracts/theming.md#the-phone-hub) already says for the hub; the privacy pages link `admin-tokens.css`, as the contract says for privacy pages, so they stay readable in a hostile theme.
- **B.** The admin look everywhere.
- **C.** The phone's light or dark setting.
- **Recommendation: A.** No contract change; the mockups draw the demo theme's "Demo night".
- **Main (2026-12-19):** open. Main follows A: hub pages link `/theming/current/tokens.css` (`modules/games/src/pages/kit.ts:90`, `modules/pizza/src/pages/kit.ts:121`, the kit's `ui_base.py:386`).
- **Answered (2026-12-24, #1560):** **A**, as recommended: the event's theme, as on the screens. The plan's drawings use Synthwave.

### L7. Does the privacy centre show retention dates?
- **A.** Yes: for an archived event, "presence goes on <date>; the rest becomes anonymous on <date>" (`presence_delete_at`, `personal_anonymise_at`).
- **B.** One general sentence.
- **Recommendation: A** ([mockup 14](14-flow-privacy-data.svg)).
- **Main (2026-12-19):** open. `personal_anonymise_at` is still contract only. It comes with #150.
- **Answered (2026-12-24, #1560):** **A**, as recommended. Later part, after Go public ([the plan](../track-app.md#later-parts-after-go-public)).

### L8. Single-task pages or tabbed pages?
- **A.** Join, check-in and sign-in keep design sheet 7's "the event up front, one task per page" (the poster, no tab bar); everything else sits in the tabbed frame.
- **B.** Every page in the tabbed frame.
- **Recommendation: A.** Sheet 7 is accepted and already built for check-in (#441).
- **Main (2026-12-19):** open. Main follows A: check-in and sign-in use the poster with no bar.
- **Answered (2026-12-24, #1560):** **A**, as recommended: signing in and checking in stay one task on a page, without the menu (#1555).

### L9. The hub on a laptop?
- **A.** The same pages in a centred column at phone width, with a "get it on your phone" QR.
- **B.** A responsive two-column layout.
- **Recommendation: A** ([mockup 05](05-install-guide.svg)).
- **Main (2026-12-19):** **answered by [0032](../../decisions/0032-hub-equal-on-pc-and-phone.md)** (amendment 5): every hub page has its own desktop layout at 1280 px, neither a centred phone column (A) nor only two columns. The "get it on your phone" QR is not needed: a PC browser gets alerts too.
- **Answered (2026-12-24, #1560):** **A**, settled by [0032](../../decisions/0032-hub-equal-on-pc-and-phone.md): every page has its own PC layout.

### L10. An empty For you?
- **A.** Hidden when there is nothing, except right after joining, when it says what will appear there.
- **B.** Always shown, with hints.
- **Recommendation: A** ([mockup 08](08-flow-sign-in-join.svg)).
- **Main (2026-12-19):** open.
- **Answered (2026-12-24, #1560):** **A**, as recommended: your own things are hidden when there are none (#1557).

### L11. What do attendees call it?
- **A.** "The Demo Event app" (the event's name), and the screen's QR label says "Get the app".
- **B.** "The hub".
- **Recommendation: A.** "Hub" is our word; attendees know the event's name. The QR label is Screen's text, an easy change.
- **Main (2026-12-19):** open. The screens' QR label says "The event hub" today (`modules/screen/src/compose/layouts.ts:67`).
- *Asked anew on the decision page (2026-12-24), as the product owner saw it:*
  > **L11. What do we call it?**
  > Today the QR on the screens says "The event hub". Nobody but us says hub.
  > - **A.** The event's own name under the icon, and "Get the app" by the QR.
  > - **B.** The event's name, and "What's on now" by the QR.
  > - **C.** LANstage under the icon.
  > - **Recommendation: B.** The code opens a page at once, and nothing has to be installed first. "Get the app" sounds like a download and scares some people off.
- **Answered (2026-12-24, #1560):** **B**, on the question as asked anew above: the event's name under the icon (#1559), and **What's on now** by the QR on the screens (#1557).

### L12. One hub bar on every hub page
*New (2026-12-19). Why: main built three bars in two shapes (#1281).* Games has Now · Games · More, with More a popover of Food, Play, Privacy and Sign in or out (`modules/games/src/pages/kit.ts:25-56`). Food has Now · Food · More (`modules/pizza/src/pages/frame.ts:15-60`). Tournament has Now · Play · Sign out (`modules/tournament/src/pages/kit.ts:185-235`). Notify's own pages have none.
- **A.** One bar component in `packages/ui` (TypeScript) with its twin in the kit's Python views, drawn by every hub page:
  - Fixed tabs: Now and Schedule. Module tabs (Games, by the Games plan's U1 B) are hidden while their module's `<module>.enabled` flag is off. More comes last and holds the rest.
  - On a phone: three tabs and More. On a PC: every tab in a top bar (0032).
  - Each module adopts it in A1's package.
- **B.** Each module keeps its own bar, kept alike by a shared stylesheet.
- **C.** A fixed bar that never changes with the flags: a module that is off shows an empty tab.
- **Recommendation: A.** Only one component keeps the bars from drifting apart again, and design decision 5 (the bar ends in More) holds. This revises L2's "the bar must not change with the modules an event runs": a tab for a module the event does not run would lead nowhere.
- **Answered (2026-12-24, #1560):** **A**, as recommended: one menu, built once and used by every page; the first package (#1555).

### L13. Now and the front door
*New (2026-12-19). Why: main built the front door (#750) before Now.* At `/` it is the kit's poster with one card: what's on, now and next, cards for Food, Play and Games, and Crew & organisers, shot at 390 and 1280 px (`scripts/demo-screenshots-front.mjs`). Mockup 03 draws Now as a page in the bar with cards.
- **A.** The front door becomes Now. The bar goes on top, the poster becomes the event header, and the cards take mockup 03's order. The Food, Play and Games cards go where the bar and For you already lead. Sign-in, check-in and join keep sheet 7's poster (L8).
- **B.** The poster front door stays as a landing page, with Now as a separate tab page behind it.
- **Recommendation: A.** One home, with no page between the QR and the answer (principle 1, "useful before it asks"), and the address the screens already print.
- *Asked anew on the decision page (2026-12-24), as the product owner saw it:*
  > **L13. The first page: Now**
  > Today the address on the screens' QR opens a poster with a few links. Now takes its place, on the same address.
  > - **A.** Now, as drawn: your own things first, then what's on, what's next, an open pizza order, the hot game, the Wi-Fi and what the big screen shows.
  > - **B.** Keep the poster as a cover, with Now one tap behind it.
  > - **C.** Now, but with only what's on and what's next.
  > - **Recommendation: A.** Scan the code and the answer is there. A box shows only when it has something to say, and your own things show once you have signed in.
- **Answered (2026-12-24, #1560):** **A**, on the question as asked anew above: Now at `/`, as drawn, in place of the front door's poster (#1557).

## D · Data and integrations

### D1. Who serves the hub?
- **A.** Notify, as [notify.md](../../../contracts/notify.md#the-hub) says: server-rendered pages beside today's check-in page, with a service worker and small scripts only where a page needs the phone (push, the camera).
- **B.** A new `hub` module that serves pages only and keeps no data.
- **C.** A client-side app, built as a bundle and served as static files.
- **Recommendation: A.** No contract change, no new container, and Notify already has the hub's session and token handling, the venue and agenda reads (`hub.py`) and the check-in pages. C would add a third way of building pages; B moves the same code to a new container for no gain the attendee sees. If Notify's pages outgrow one module, the health pass can split them later.
- **Main (2026-12-19):** open. Main follows A for Notify's own pages: the front door and Play are server-rendered by Notify. Module pages are served by their modules (D2).
- **Answered (2026-12-24, #1560):** **A**, as recommended: Notify, which draws today's first page, draws Now and Schedule (#1556, #1557).

### D2. How do module pages join the hub?
- **A.** Each module renders its own attendee pages on its own paths with the frame's markup from `packages/ui` (the event header, the tab bar, the tokens); the hub draws only its own pages.
- **B.** The hub renders everything from the module APIs; modules have no attendee pages.
- **C.** The hub embeds module pages in frames.
- **Recommendation: A.** It matches how organiser pages work (one shell, each module its pages), keeps each module's flow with its owner (#119), and C is ruled out by [0010](../../decisions/0010-scope.md) (no page embedding) ([mockup 09](09-more.svg)).
- **Main (2026-12-19):** **answered by main (A)**, all but the bar. Games, Food and Tournament draw their own pages on their own paths. Each draws its own bar, so the shared frame is L12.
- **Answered (2026-12-24, #1560):** **A**, built by main: Games, Food and Tournament draw their own pages, and they get the shared menu (#1555).

### D3. The installed app's scope?
- **A.** The manifest's `scope` is `/` (the whole event hostname) with `start_url` `/notify/`, so module pages and the organiser door stay inside the app; the service worker's scope stays `/notify/` (push and the hub's own offline pages only).
- **B.** Scope `/notify/` for both: module pages open in a browser tab.
- **C.** Scope `/` for both: the service worker also controls admin and module pages.
- **Recommendation: A.** B breaks the "one app" feel at every module link; C lets one worker cache pages it does not own, admin included ([mockup 19](19-hub-map.svg)).
- **Main (2026-12-19):** open; changed. The start URL depends on D21 (the home is `/` today). Admin's worker already holds scope `/` (D22). No manifest is served yet.
- **Answered (2026-12-24, #1560):** **A**, as recommended: the app covers every page of the hostname, so no link jumps out of it (#1559).

### D4. The next event: what happens to an installed hub?
A PWA, its push permission and its subscription belong to one hostname, each event has its own hostname, and Notify deletes every subscription when an event is archived ([mockup 18](18-flow-next-event.svg)).
- **A.** A new install per event, as the contracts are.
- **B.** A series hostname that moves: the series gets a lasting hostname, which the superadmin moves to the new event when it is cloned; the installed app and its permission stay, and the hub subscribes again silently on its first open in the new event.
- **C.** One hub on the platform domain with an event picker.
- **Recommendation: B.** Regulars come to several events a year at one venue (0022); asking them to install and allow alerts again each time throws away the hub's best feature. C breaks "the tenant comes from the hostname" and host-only cookies (0013, #52). **Contract** (tenants.md: moving a hostname between events of one series; additive), and high risk (tenancy), so its own issue, not inside the hub's packages.
- **Main (2026-12-19):** open. Unchanged: archiving deletes subscriptions, and series wait for #150.
- **Answered (2026-12-24, #1560):** **B**, as recommended: one icon that lives on from event to event, its own high-risk issue. Later part, after Go public ([the plan](../track-app.md#later-parts-after-go-public)).

### D5. Which zone does Now show?
- **A.** The zone of the screen whose QR was scanned (Screen adds `?zone=<key>` to the hub QR's URL), remembered on the phone; the event's first zone otherwise.
- **B.** Always the event's main zone.
- **Recommendation: A.** In a venue with a main hall and a stage the right "now" depends on where you stand ([mockup 03](03-now.svg)). **Contract** (screen.md, Header and hub QR: the zone in the URL; additive).
- **Main (2026-12-19):** open. The QR carries no zone (`layouts.ts:67`).
- **Answered (2026-12-24, #1560):** **A**, as recommended: the code on a screen opens that screen's place (#1557).

### D6. How does Now stay current?
- **A.** Read on open and when the page becomes visible, then every 60 s while visible, with `ETag` and `agenda_version` so an unchanged answer is a 304.
- **B.** A push stream (server-sent events) per phone.
- **C.** Only when a push arrives.
- **Recommendation: A.** Phones suspend background pages, so a stream mostly reconnects; 2,000 visible phones polling every 60 s with 304s is about 33 small requests a second. B can come later if O3's test asks for it.
- **Main (2026-12-19):** open.
- **Answered (2026-12-24, #1560):** **A**, as recommended: a page reads again when it is opened and once a minute while it is seen (#1556, #1557).

### D7. How does following one run-of-show item work?
Decided by the product owner on 2026-11-14 (#160): keep it; plan it with the hub's Now pages.
- **A.** The agenda's `schedule` topic gains a personal part with scope `entity` (`agenda_item`), with `agenda.item.removed` as its `removed` event; the hub's item page gets a Follow button for members.
- **B.** A separate topic, `schedule_item`, owned by the agenda.
- **Recommendation: A.** Notify's entity follows already do this for games; one topic keeps "Schedule" one line on the alerts page. **Contract** (notify.md's `schedule` row and the agenda's registration; additive) ([mockup 04](04-schedule.svg)).
- **Main (2026-12-19):** open (how). The `schedule` topic has only its event part (`modules/agenda/src/lanstage_agenda/topic.py:31-41`). Entity follows with push are built for games (#1294), which is A's pattern.
- *Asked anew on the decision page (2026-12-24), as the product owner saw it:*
  > **D7. The schedule, and following one thing**
  > You settled that a member can follow one item. This is how it looks.
  > - **A.** One list per day, with a star on each row that can be followed. A tap opens the item. On a PC the item opens beside the list.
  > - **B.** The same list, but the star only on the item's own page.
  > - **C.** A timetable with a column for each place (hall, stage, lounge).
  > - **Recommendation: A.** One tap to follow, and a late or cancelled item is easy to spot. A guest who taps a star is asked to sign in. C gets too narrow on a phone.
- **Answered (2026-12-24, #1560):** **A**, on the question as asked anew above, **with the product owner's note:** "Why only one item at a time? It would be better if attendee could follow as many items as he wants?" So there is **no limit on followed items**, and the decision of 2026-11-14 at the top of this bank (one item) is replaced. How it is built stays the pack's A: the `schedule` topic's personal part with the agenda item as its entity (#1556).

### D8. A calendar file of the run of show?
- **A.** No.
- **B.** A personal `.ics` of the followed items.
- **C.** The public run of show as a calendar feed.
- **Recommendation: A.** A calendar copy goes stale at the first live delay, which is exactly when the hub is right.
- **Main (2026-12-19):** open.
- **Answered (2026-12-24, #1560):** **A**, as recommended: no calendar file.

### D9. Several phones per person, two events on one phone?
- **A.** As built: one subscription per phone and event; the alerts page lists "2 phones get your alerts" from the export and can remove one.
- **B.** As built, with no list.
- **Recommendation: A** ([mockup 06](06-alerts.svg)).
- **Main (2026-12-19):** open. Since 0032 "phones" reads "devices": a PC browser is one too.
- **Answered (2026-12-24, #1560):** **A**, as recommended: the bell page lists the devices that get your alerts, each removable (#1558).

### D10. What happens to today's check-in page?
- **A.** It stays the page the phone's camera opens, server-rendered and working without scripts, now drawn in the hub's frame; the hub's scanner opens the same page.
- **B.** It is replaced by a hub page that needs scripts.
- **Recommendation: A** ([mockup 10](10-check-in.svg)).
- **Main (2026-12-19):** open. A matches main: the page works without scripts. It has no frame yet.
- **Answered (2026-12-24, #1560):** **A**, as recommended: check-in keeps working as today.

### D11. Which join links does Play offer?
- **A.** Discord voice channels (the bot knows them) now; a game's own launch or lobby link when the games catalogue gets one (the Games track).
- **B.** Discord only, ever.
- **Recommendation: A** ([mockup 11](11-play.svg)).
- **Main (2026-12-19):** open. It waits for the bot's named reads (#853). Games has store links and the wiki link, not launch links.
- **Answered (2026-12-24, #1560):** **A**, as recommended. Later part, after Go public ([the plan](../track-app.md#later-parts-after-go-public)).

### D12. Can a person delete their own account?
[tenants.md](../../../contracts/tenants.md#privacy-and-retention) says self-service account deletion belongs to the hub's privacy centre; today only the superadmin can.
- **A.** Add `DELETE /api/tenants/me`: it deletes the caller's user as the superadmin's delete does and emits `tenants.user.deleted`, which every module already handles.
- **B.** A "request deletion" button that tells the superadmin.
- **C.** Not in this track.
- **Recommendation: A.** **Contract** (tenants.md; additive), high risk (personal data); built in the privacy centre's package ([mockup 14](14-flow-privacy-data.svg)).
- **Main (2026-12-19):** open. Tenants' users and the superadmin's delete are not routed yet (#150). Four modules already handle `tenants.user.deleted`.
- **Answered (2026-12-24, #1560):** **A**, as recommended. Later part, after Go public ([the plan](../track-app.md#later-parts-after-go-public)).

### D13. How is the export delivered?
- **A.** The phone calls each module's `me/export` and saves one JSON file; nothing is stored on the server.
- **B.** A server job that builds a zip and sends a link.
- **Recommendation: A.** Nothing new to keep, secure or delete.
- **Main (2026-12-19):** open. Five modules serve `me/export` (the brief, What is built).
- **Answered (2026-12-24, #1560):** **A**, as recommended. Later part, after Go public ([the plan](../track-app.md#later-parts-after-go-public)).

### D14. What does "Leave this event" do?
- **A.** It ends membership only (`DELETE /api/tenants/me/membership`); the person's data at the event stays until its retention date, and the page offers "Delete my data at this event" beside it.
- **B.** Leaving also deletes the person's data at the event.
- **Recommendation: A.** Two clear actions instead of one surprising one.
- **Main (2026-12-19):** open. Leave is contract only (#150).
- **Answered (2026-12-24, #1560):** **A**, as recommended. Later part, after Go public ([the plan](../track-app.md#later-parts-after-go-public)).

### D15. Which access settings does the track build pages for?
`admin_access`, `info_page_mode` and `membership` live in tenants, and the Go-public track builds the people part (#150, #52).
- **A.** None: the track adds only a plain-words summary of who can see what (on the organiser's access page and in the hub's About), and the refusal page's text.
- **B.** The whole Event → Access page.
- **Recommendation: A** ([mockup 15](15-organiser-access.svg)).
- **Main (2026-12-19):** open. The access page and `admin_access` are built (admin's access page; the default is now `internet`).
- **Answered (2026-12-24, #1560):** **A**, as recommended. Later part, after Go public ([the plan](../track-app.md#later-parts-after-go-public)).

### D16. Where do announcements come from?
- **A.** Now shows the active announcements from Moments' API (#115); the inbox holds them through Notify's `announcements` topic.
- **B.** Only through Notify.
- **Recommendation: A.** A guest who never turned on alerts still sees the latest one on Now.
- **Main (2026-12-19):** **answered (A), built.** The front door reads `GET /api/moments/announcements/live` (#780), and the `announcements` topic fills the inbox.
- **Answered (2026-12-24, #1560):** **A**, built by main: the crew's latest message is on the first page already, and stays on Now (#1557).

### D17. "On the big screen": text or picture?
- **A.** Text from `GET /api/screen/now?zone=` (what the zone shows, as view-models).
- **B.** A live miniature of the screen.
- **Recommendation: A.** The miniature needs the virtual-screen render on every phone; text is light and readable.
- **Main (2026-12-19):** open. `GET /api/screen/now?zone=` is built (`modules/screen/src/compose/routes.ts:60`).
- **Answered (2026-12-24, #1560):** **A**, as recommended: one line of text, not a picture of the screen (#1557).

### D18. How does For you learn what each module has for the person?
- **A.** Each module's own "my" read (the tournament's matches, the pizza orders), each read by the hub in its own shape.
- **B.** A small shared convention beside the privacy convention: `GET /api/<module>/me/summary` → a list of cards (`title`, `subtitle`, `state`, `starts_at`, `url`); the hub shows them in time order; a 404 means nothing to show.
- **Recommendation: B.** The hub then never learns a module's shapes, and a module added later (the Apps track, #193) appears in For you with no change to the hub. Notify's check-in is its first user, pizza and the tournament follow in their steps. **Contract** (contracts/README.md; additive).
- **Main (2026-12-19):** open; changed. The tournament already serves `me/summary` and Play reads it (`hub.py:89`). So the first user is the tournament, not Notify's check-in. Pizza's contract waits for this answer. contracts/README.md has no convention yet.
- **Answered (2026-12-24, #1560):** **B**, as recommended: each module says what it has for you through `me/summary`, and Now shows it in time order (#1557).

### D19. What is kept on the phone for offline use?
- **A.** The app shell, Now's and Schedule's last answers, and the inbox's last page.
- **B.** Nothing: online only.
- **C.** Everything, module pages included.
- **Recommendation: A.** 0022 drops an offline-first *player*, not a cached hub; a hall full of phones on one Wi-Fi is when the cache pays ([mockup 17](17-states.svg)).
- **Main (2026-12-19):** open.
- **Answered (2026-12-24, #1560):** **A**, as recommended: Now, the schedule and the latest news open without a network (#1559).

### D20. Where does a guest's subscription token live?
- **A.** In the phone's storage for the event's hostname, where the service worker and the pages can read it.
- **B.** Also in a cookie.
- **Recommendation: A.** A cookie would send it with every request for no use.
- **Main (2026-12-19):** open.
- **Answered (2026-12-24, #1560):** **A**, as recommended: a guest's alert key stays in their own browser (#1558).

### D21. The hub's home and its paths
*New (2026-12-19). Why: main moved the home.* `/notify/` redirects to the front door at `/` (#750, `deploy/Caddyfile:160-166`). Module pages sit on `/games/`, `/pizza/` and `/tournament/`, and Play on `/notify/play`. [notify.md, The hub](../../../contracts/notify.md#the-hub) still says "a static PWA served by Notify under `/notify/`" and lists `/notify/join`, which nothing serves.
- **A.** The home is `/` (Now, the manifest's `start_url`). The hub's own pages stay under `/notify/`: Schedule, an item, alerts, the inbox, privacy, join and the install guide. notify.md's route map lists every hub page with its owner and fixes the "static PWA" wording.
- **B.** Everything goes back under `/notify/`: `/notify/` becomes Now and `/` redirects there.
- **C.** The hub's pages at the root (`/schedule`, `/alerts`, …), served by Notify.
- **Recommendation: A.** `/` is what people type and what the screens' QR reaches today. `/notify/` keeps Caddy's one-prefix-per-module rule, which C breaks (the Caddyfile hands Notify the bare `/` only). **Contract** (notify.md, The hub; additive).
- **Answered (2026-12-24, #1560):** **A**, as recommended: the first page keeps its address, `/` (#1557).

### D22. The hub's service worker beside admin's
*New (2026-12-19). Why: main has a worker at scope `/`.* Admin registers `/admin/static/sw.js` with scope `/` on every signed-in organiser page, for the offline page of every module's organiser pages (`modules/admin/src/lanstage_admin/static/shell.js:6-8`, `Service-Worker-Allowed: /`). A hostname has one worker per scope: a second registration at `/` replaces admin's, and a worker at `/notify/` does not control the home at `/`.
- **A.** One worker for the event hostname at scope `/`, served by Notify. It does push and the hub's offline pages, and it keeps admin's offline page by importing admin's script (`importScripts`), so each module still owns its part.
- **B.** The hub's worker at scope `/notify/` only. Push works from any scope, but Now at `/` gets no offline copy (D19).
- **C.** Admin's worker moves to scope `/admin/` and the hub takes `/`. The other modules' organiser pages (`/agenda/`, `/notify/admin/`, `/theming/studio/`) then lose the offline page.
- **Recommendation: A.** An organiser is often an attendee too, on the same hostname and browser, and keeps both the offline page and push. A test registers both parts and checks each. **Contract** (notify.md and admin.md: who serves the worker; additive).
- **Answered (2026-12-24, #1560):** **A**, as recommended: one background worker for the hostname, which keeps admin's offline page (#1558).

## E · Edge cases and failure

### E1. The venue's Wi-Fi is saturated
- **A.** The cached pages (D19) with "Offline · showing 18:40"; alerts and check-in say they need the network.
- **B.** An error page.
- **Recommendation: A** ([mockup 17](17-states.svg)).
- **Main (2026-12-19):** open.
- **Answered (2026-12-24, #1560):** **A**, as recommended: the last known page, marked "Offline, showing 18:40" (#1559).

### E2. A module is down, or the event does not run it
- **A.** Each card fails alone with "can't load right now"; a module the event does not run (its feature flags, [tenants.md](../../../contracts/tenants.md#feature-flags), or a 404 by the privacy convention) never shows, and is never an error.
- **B.** The page fails as a whole.
- **Recommendation: A.**
- **Main (2026-12-19):** **answered by main (A)** where pages exist: the front door leaves out a part whose module does not answer, and hides a card whose `<module>.enabled` flag is off. Play does the same. It stays the rule for new pages.
- **Answered (2026-12-24, #1560):** **A**, built by main, and the rule for the new pages: a box whose module is down or switched off is left out.

### E3. An iPhone without the hub on the home screen
Safari offers web push only to a site added to the home screen (iOS 16.4 and later).
- **A.** The alerts card shows the install guide instead of the permission prompt.
- **B.** Ask anyway, and fail.
- **Recommendation: A** ([mockup 05](05-install-guide.svg)).
- **Main (2026-12-19):** open.
- **Answered (2026-12-24, #1560):** **A**, as recommended: on an iPhone the steps for the home screen come first (#1559).

### E4. Discord's in-app browser and other in-app browsers
Links from Discord open in its own browser, which cannot install a PWA or show push.
- **A.** Detect it and say "Open in your browser" with a copy-link fallback; reading keeps working.
- **B.** Ignore it.
- **Recommendation: A.** Discord is the event's second surface, so many people will arrive this way ([mockup 05](05-install-guide.svg)).
- **Main (2026-12-19):** open. The source update at the top of the brief is a live example.
- **Answered (2026-12-24, #1560):** **A**, as recommended: opened inside Discord, the page says how to open it in the real browser (#1558).

### E5. Signing in from an installed hub
An app on an iPhone's home screen keeps its own cookies, apart from Safari's, so a sign-in finished in Safari does not reach it.
- **A.** The sign-in round trip must finish inside the installed app (#52 already has the criterion), tested on iOS and Android before the signed-in hub ships.
- **B.** Sign in only in the browser.
- **Recommendation: A.** It is the riskiest part of the track; test it first ([mockup 08](08-flow-sign-in-join.svg)).
- **Main (2026-12-19):** open. It waits for #52.
- **Answered (2026-12-24, #1560):** **A**, as recommended: tested first when we go public. Later part, after Go public ([the plan](../track-app.md#later-parts-after-go-public)).

### E6. A push whose details cannot load
- **A.** A text per topic from the registry ("Demo Event: a schedule change. Open the app to read it.").
- **B.** One generic text.
- **Recommendation: A** ([mockup 07](07-notifications.svg)).
- **Main (2026-12-19):** open. The payload is id-only today (`modules/notify/README.md`, Web Push).
- **Answered (2026-12-24, #1560):** **A**, as recommended (#1558).

### E7. A notification for something that is gone
- **A.** The page says what happened ("This item was removed from the schedule", "This has passed") and shows what it can.
- **B.** A 404 page.
- **Recommendation: A.**
- **Main (2026-12-19):** open.
- **Answered (2026-12-24, #1560):** **A**, as recommended: the page says what happened, for example that the item was removed (#1556).

### E8. A member who opted out of presence tries to check in
Check-ins are presence data; #294 stops recording them for an opted-out user.
- **A.** The hub says "You chose not to record your presence, so check-in is off" with a link to Privacy, and does not open the scanner.
- **B.** The check-in silently records nothing.
- **Recommendation: A** ([mockup 10](10-check-in.svg)).
- **Main (2026-12-19):** **overtaken.** #882 removed `presence_opt_out` (nobody hides from the counts), so there is no opt-out to check, and #294 has nothing left to do.
- **Answered (2026-12-24, #1560):** **A**, overtaken by #882: nobody hides from the counts.

### E9. A person who opted out of presence and Play
- **A.** Nothing extra: the bot never records them, so they never show; the privacy page says "you don't appear in Play".
- **B.** Nothing at all.
- **Recommendation: A** ([mockup 11](11-play.svg)).
- **Main (2026-12-19):** **overtaken.** No opt-out exists (#882), and names are public ([0034](../../decisions/0034-names-are-public.md)).
- **Answered (2026-12-24, #1560):** **A**, overtaken by #882 and [0034](../../decisions/0034-names-are-public.md): names are public.

### E10. A module is down during a delete
- **A.** The page shows each module's answer and retries the ones that failed; the account delete (D12) runs server-side through `tenants.user.deleted` anyway.
- **B.** A server job that finishes per-event deletes.
- **Recommendation: A** ([mockup 13](13-privacy-centre.svg)).
- **Main (2026-12-19):** open.
- **Answered (2026-12-24, #1560):** **A**, as recommended. Later part, after Go public ([the plan](../track-app.md#later-parts-after-go-public)).

### E11. The last event admin deletes their account
- **A.** Refused with a reason: hand the event to another admin first.
- **B.** Allowed; the superadmin fixes the event.
- **Recommendation: A.** **Contract** (tenants.md, with D12).
- **Main (2026-12-19):** open, with D12.
- **Answered (2026-12-24, #1560):** **A**, as recommended. Later part, after Go public ([the plan](../track-app.md#later-parts-after-go-public)).

### E12. A guest lost the subscription token
Clearing a site's data loses the token; when the browser keeps the push subscription, subscribing again with the same endpoint is 409 `subscription_exists`, because the caller cannot prove it owns it.
- **A.** Accept proof of possession: a new subscribe with the same endpoint *and* the same `keys.auth` secret (which only that browser holds) replaces the old subscription.
- **B.** As is: the old one lives until the push service answers 410 or the event is archived.
- **Recommendation: A.** **Contract** (notify.md, Web Push; additive) ([mockup 14](14-flow-privacy-data.svg)).
- **Main (2026-12-19):** open. A second subscribe is still 409 `subscription_exists` (`subscriptions.py:197-202`).
- **Answered (2026-12-24, #1560):** **A**, as recommended: somebody who cleared their browser can turn alerts on again (#1558).

### E13. The primary hostname changes during the event
- **A.** The old hostname stays as an alias until the event is archived, so installed hubs keep working.
- **B.** The superadmin's problem.
- **Recommendation: A**, as a rule in the hostname runbook (no contract change: an event may already have several hostnames).
- **Main (2026-12-19):** open.
- **Answered (2026-12-24, #1560):** **A**, as recommended: the old address keeps working until the event is archived, a rule in the hostname runbook; no package of the first part builds it.

### E14. The info-page mode changes mid-event
- **A.** The hub shows the closed state at once (mockup 17) and tells a guest that their alerts are paused, as Notify already pauses them in mode `sign_in`.
- **B.** Pages just fail.
- **Recommendation: A.**
- **Main (2026-12-19):** open, half built. The front door shows the closed state, and Notify pauses guests' pushes in mode `sign_in`.
- **Answered (2026-12-24, #1560):** **A**, as recommended: the page says it is closed, and guests' alerts pause; the installed app says so too (#1559).

### E15. The hub on plain http
*New (2026-12-19). Why: the IP-mode stack and the test VM serve plain http on port 80 (`deploy/Caddyfile`, `:80`), and the brief's Go-public split proposes building parts before HTTPS (#51).* Browsers allow a service worker, push and install only on https or `localhost`.
- **A.** On plain http the hub is pages only. The alerts card says that alerts need the event's https address, and the install offer is hidden. CI tests the worker and push on `localhost`.
- **B.** Alerts are hidden on http without a word.
- **Recommendation: A.** A guest is told why, not shown a button that fails, and the pages work the same on both.
- **Answered (2026-12-24, #1560):** **A**, as recommended: without https the page says why alerts cannot be turned on yet (#1558), and the offer to get the app is hidden (#1559).

## O · Operations and scale

### O1. A page-weight budget?
- **A.** Yes: first load at most 150 KB over the wire, a repeat visit at most 20 KB, checked in CI.
- **B.** No budget.
- **Recommendation: A.** The VM is remote ([0011](../../decisions/0011-hosting-on-remote-vm.md)): every byte crosses the venue's uplink, 2,000 times.
- **Main (2026-12-19):** open.
- **Answered (2026-12-24, #1560):** **A**, as recommended: at most 150 KB on the first visit, checked in CI (#1556, #1557, #1559).

### O2. What the hub costs the VM
- **A.** Measure it in O3's test: requests per second at 2,000 visible phones (D6), and the push fan-out.
- **B.** Assume it is small.
- **Recommendation: A.**
- **Main (2026-12-19):** open.
- **Answered (2026-12-24, #1560):** **A**, as recommended: measured in the same test as O3 (#1558).

### O3. A test at the large event's size?
- **A.** On the demo stack with a fake push service: 2,000 subscriptions, one event-wide notification, all delivered within a set time (proposed: 60 s), and the cap and quiet hours held.
- **B.** Leave it to the backlog's load harness (0022).
- **Recommendation: A**, as the track's own small test; the full harness stays in the backlog ([mockup 07](07-notifications.svg)).
- **Main (2026-12-19):** open. `modules/notify/tests/fakepush.py` is a fake push service to start from.
- **Answered (2026-12-24, #1560):** **A**, as recommended: a test with 2,000 subscriptions and a fake push service (#1558).

### O4. The VAPID key
A new key breaks every push subscription (the notify module's README).
- **A.** It is in the backups off the VM (#55) and in the restore drill, and the runbook says never to rotate it during an event.
- **B.** As is.
- **Recommendation: A.**
- **Main (2026-12-19):** open.
- **Answered (2026-12-24, #1560):** **A**, as recommended: the key that signs alerts goes into the backups off the VM. Later part, after Go public ([the plan](../track-app.md#later-parts-after-go-public)).

### O5. The privacy centre's deadline
- **A.** It is in place before the dress rehearsal (step 15), as the roadmap says, and the track's order puts it right after the signed-in hub.
- **B.** Whenever.
- **Recommendation: A.** The track's only date-bound item ([mockup 13](13-privacy-centre.svg)).
- **Main (2026-12-19):** open. The roadmap still says it (step 15).
- **Answered (2026-12-24, #1560):** **A**, as recommended: the privacy pages are ready before the dress rehearsal (step 15). Later part, after Go public ([the plan](../track-app.md#later-parts-after-go-public)).

### O6. Go public and the hub
0022: the hub opens to the public only after a go-public checklist.
- **A.** The hub ships to the test VM as soon as it is built; a real event uses it only after the Go-public checklist (#51) is done.
- **B.** A per-event switch that turns the hub on.
- **Recommendation: A.** The checklist already gates the hostname and HTTPS; a second switch adds nothing.
- **Main (2026-12-19):** open; changed. The roadmap now starts step 11 after Go public's HTTPS and sign-in (#51, #52). The brief's [Go-public split](../track-app.md#the-go-public-split) says what could be built before them.
- **Answered (2026-12-24, #1560):** **A**, as recommended: on the test server as soon as it is built; a real event uses it after Go public.

### O7. Delivery health for organisers
- **A.** Delivery counts per topic (`notify.stats.read`, built) on the organiser's Notify page, and the push failure rate in Admin → Health.
- **B.** Logs only.
- **Recommendation: A.**
- **Main (2026-12-19):** **mostly answered (A).** #782 built the delivery-health box (the last push sent or failed, with its reason) and the crew test on Notify's topics page (`health_box.py`, `crew_test.py`). The failure rate in Admin → Health is left.
- **Answered (2026-12-24, #1560):** **A**, mostly built (#782). The failure rate in Admin → Health is not in the first part.

### O8. Which browsers?
- **A.** The last two versions of Safari on iOS (16.4 or later), Chrome on Android, Samsung Internet and Firefox; CI runs the hub's browser tests in WebKit and Chromium at phone size.
- **B.** Chrome only.
- **Recommendation: A.**
- **Main (2026-12-19):** open.
- **Answered (2026-12-24, #1560):** **A**, as recommended: the last two versions of iPhone, Android, Samsung's browser and Firefox; real phones are tried once there is https (#51).

### O9. Screenshots
- **A.** Every hub page joins the demo screenshots at phone width (`*-phone.png`), as the screenshot rule asks for every user-facing page ([docs/ci.md](../../ci.md#tiers)).
- **Recommendation: A.**
- **Main (2026-12-19):** **answered, and widened by [0032](../../decisions/0032-hub-equal-on-pc-and-phone.md):** every hub page is shot at 390 and 1280 px. The front door and Games already have both. Play has only the phone shot.
- **Answered (2026-12-24, #1560):** **A**, settled by [0032](../../decisions/0032-hub-equal-on-pc-and-phone.md): every page is shot at 390 and 1280 px.

## P · Plan and scope

### P1. The track's issue set
- **A.** As proposed in the brief ([Proposed issue changes](../track-app.md#proposed-issue-changes)): A1 and A2 rewritten (the backend exists), A3 rewritten with its dependencies named, A4 kept, A5 with self-service deletion, A6 narrowed to a recap, reactions added, the series hostname added if D4 is B.
- **B.** The epic's six items as written.
- **C.** Fewer, bigger issues.
- **Recommendation: A.**
- **Main (2026-12-19):** open. The brief's issue set is marked against main.
- **Answered (2026-12-24, #1560):** **A**, as recommended: the first part's five packages, #1555–#1559; the rest is written after Go public from the proposed issues ([the plan](../track-app.md#plan)).

### P2. The order
- **A.** The guest hub and alerts first (they need nothing beyond step 3); the signed-in hub after #52 and #150 (Go public); the privacy centre right after it and before step 15; Play after step 6's bot read API; reactions after step 4 and the signed-in hub; the recap last.
- **B.** The epic's order, one at a time.
- **Recommendation: A** ([brief, Order](../track-app.md#order-a-sketch-for-the-planner)).
- **Main (2026-12-19):** open; changed. The roadmap's start rule (after #51, #52) and P11 decide how much goes before Go public.
- **Answered (2026-12-24, #1560):** **A**, as recommended: the pages and alerts first, then signing in, then privacy, then reactions.

### P3. Does Play wait for its sources?
- **A.** Yes: it is built after the bot's read API (step 6, #122) exists, and gains games and follows when the Games track lands.
- **B.** Build it now against fixtures.
- **Recommendation: A.** Lean scope: no pages without their data ([mockup 11](11-play.svg)).
- **Main (2026-12-19):** open, half met. The Games track landed (follows, surges). The bot's named reads did not (#853).
- **Answered (2026-12-24, #1560):** **A**, as recommended: who plays what comes once the bot sends the names to the hub. Later part, after Go public ([the plan](../track-app.md#later-parts-after-go-public)).

### P4. How much of the player's side lives in the hub?
- **A.** The hub frames and links; the tournament module owns its pages (my matches, the match page, check-in by `tournament:<ref>`), and step 7's brief decides the player flow (lobby id, "I can't make it", reporting).
- **B.** The hub builds the match page itself.
- **Recommendation: A** ([mockup 12](12-flow-match-called.svg)).
- **Main (2026-12-19):** **answered by main and step 7's plan (A).** The tournament owns its pages (My sessions, standings, champions), and Notify's Play links them. The match page and lobby id are step 7's issue "the player's pages in the hub's frame". Check-in by `tournament:<ref>` is ruled out (presence in the lobby, [tournament.md](../../../contracts/tournament.md)).
- **Answered (2026-12-24, #1560):** **A**, settled by main and step 7's plan: the tournament owns the match pages.

### P5. Reactions in this track?
- **A.** Yes, an issue of its own: Moments' reactions API (the fixed set, the rate limit, off in a quiet scene, the crew switch), the drawing on the screen as step 4's mockup 15 has it, and the hub's buttons.
- **B.** Leave them to the Apps track.
- **Recommendation: A.** Step 4 handed them here (its P4 B).
- **Main (2026-12-19):** open. Step 4's engine is built (#112).
- **Answered (2026-12-24, #1560):** **A**, as recommended: reactions as their own package. Later part, after Go public ([the plan](../track-app.md#later-parts-after-go-public)).

### P6. Memories
0022 names memories in the track; tenants.md says Moments keeps them when `memories_opt_in` is on, but no module knows who is in a photo ([mockup 16](16-memories.svg)).
- **A.** Photos: people tag themselves in the event's photos and keep them for 12 months.
- **B.** A recap of the person's own records (matches, results, orders, check-in) after the event; photos to "Not scheduled yet".
- **C.** Memories to "Not scheduled yet" altogether.
- **Recommendation: B.** It needs no new storage and no tagging; until something reads `memories_opt_in`, the privacy centre does not show that switch (a switch that does nothing misleads).
- **Main (2026-12-19):** open. Nothing reads `memories_opt_in` yet.
- **Answered (2026-12-24, #1560):** **B**, as recommended: a summary of your own event afterwards, no photo tagging. Later part, after Go public ([the plan](../track-app.md#later-parts-after-go-public)).

### P7. Organisers reaching admin from anywhere: whose is it?
The roadmap's App item 3 includes "event admin reachable from the internet with sign-in, behind a venue-or-Tailscale switch", but `admin_access` is already in tenants and #52 carries the criterion.
- **A.** The Go-public track builds and enforces the switch; this track adds only the hub's door (U13) and the plain-words summary (D15).
- **B.** This track builds the switch too.
- **Recommendation: A**, with a `Roadmap note:` to move the line.
- **Main (2026-12-19):** **answered (A), built.** `admin_access` is enforced by the kit in every module, with its refusal page and admin's access page. The roadmap line is #1307's.
- **Answered (2026-12-24, #1560):** **A**, built: the crew's access switch exists.

### P8. The track's exit criteria (the roadmap says: set when the track is planned)
- **A.** On the demo stack: a guest scans the Pulse's QR, sees now and next, turns on alerts and gets a delay's push within 10 s; a member joins with the link, follows an item, checks in, and gets an urgent push during quiet hours; export and delete work across every module the demo runs; O3's fan-out passes; every hub page has its phone screenshot.
- **B.** Fewer, set by the plan.
- **Recommendation: A.**
- **Main (2026-12-19):** open. The brief's version names both widths (0032).
- **Answered (2026-12-24, #1560):** **A**, as recommended, for the whole step. The first part is done when, on the demo stack, somebody scans the screen's code, sees now and next, turns on alerts, and gets a delay's alert within 10 seconds.

### P9. Polls in the hub?
Polls are dropped by [0010](../../decisions/0010-scope.md), and #193 lists no-code polls; the product owner has kept the question open.
- **A.** Not in this track: if polls come back, the Apps track (#193) builds them, and the hub shows them as any module page in its frame.
- **B.** This track builds polls.
- **Recommendation: A.** A new record would be needed first (0022: a dropped item comes back only through a new issue and a record).
- **Main (2026-12-19):** open.
- **Answered (2026-12-24, #1560):** **A**, as recommended: no polls in this step.

### P10. The hub's first package: how much?
- **A.** A1 and A2 as one package (the shell and alerts share pages and the service worker), with the per-item follow (D7) and the route map in notify.md.
- **B.** A1 alone first.
- **Recommendation: A.** Fewer, fuller packages cost less (AGENTS.md, package plan); the two together stay under 4,000 lines.
- **Main (2026-12-19):** open. The package limit is now about 10,000 changed lines (AGENTS.md, Package plan), and the one hub bar (L12) joins this package.
- *Asked anew on the decision page (2026-12-24), as the product owner saw it:*
  > **P10. Build this first part now, before going public?**
  > Nothing here needs your domain. It works in a browser at once. Real phones can install it and get alerts once the event has a secure (https) address, which comes with going public.
  > - **A.** Yes, all four packages.
  > - **B.** Only the menu and the pages (1 and 2). Alerts and the app wait until we go public.
  > - **C.** Wait with all of it.
  > - **Recommendation: A.** Alerts can be built and tested here, so they are ready the day the domain is. You accept every PR that changes how something looks.
- **Answered (2026-12-24, #1560):** **A**, on the question as asked anew above: build the first part now, before Go public, all of it (#1555–#1559). Real phones get alerts and the installed app once there is https (#51).

### P11. Members-only parts before #150: on the seam?
*New (2026-12-19). Why: until #150 every module counts every signed-in session as a member* (`access.is_member` in notify, `everySessionIsMember` in games, tournament and pizza). #1298 recorded this as a known gap. Games, Tournament and Play already ship members-only parts on it.
- **A.** Yes, as the other modules did. Following an item, For you and reactions ship on the seam, each tested with a fake that says no. #150 switches every module at once.
- **B.** Wait for #150 for anything members-only.
- **Recommendation: A.** The seam is one function per module. Before Go public, sessions exist only for the crew and testers (the docstring of `is_member`). The real events that would expose the gap come after #51 and #150 anyway.
- **Answered (2026-12-24, #1560):** **A**, as recommended: following and your own things work for anyone signed in, until joining exists.

### P12. Where "who plays what" lives
*New (2026-12-19). Why: main gave the names elsewhere.* `/notify/play` (#948) is the tournament player's page: matches, sessions and where to go. Games has one game's page with "Playing now", waiting for the bot's named reads (#853). The pack's Play (mockup 11) held now playing, voice and one game.
- **A.** Who plays a game goes on Games: its list and one game's page, from #853. Who is in voice goes on Play, under "where to go". A4 becomes `feat(games,notify): who plays what and who is in voice`, after #853.
- **B.** The pack's Play: a now-playing page beside the tournament's, under Play.
- **C.** Not in the hub: the screens show it.
- **Recommendation: A.** The Games plan says "Play is about my matches and where to go; Games is about the room" (its U1), and A needs no new tab.
- **Answered (2026-12-24, #1560):** **A**, as recommended: who plays a game shows on Games, who is in voice on Play. Later part, after Go public ([the plan](../track-app.md#later-parts-after-go-public)).
