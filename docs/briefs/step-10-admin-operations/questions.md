# Step 10 question bank: admin operations

The open questions of the [step 10 research pack](../step-10-admin-operations.md), for the product owner's brainstorming session. Each has its options and a recommendation; the IDs (U3, D10, …) are used in the brief and in the mockups' notes. **Decide first:** the eight marked **Needs you**, in the brief's [Decide in the session](../step-10-admin-operations.md#decide-in-the-session).

Six themes: the step itself (P), who uses it and how (U), look and feel (L), data and integrations (D), edge cases and failure (E), operations and scale (O). 77 questions.

**Refreshed 2026-12-09** ([#1070](https://github.com/Tammilanit/canccuplatform-next/issues/1070)) against what steps 3–7 built since the pack was written. Each question now ends with one status line:
- **Built:** the build already answers it (the file or PR is linked).
- **Recommended:** the recommendation stands, or is updated with its reason. Accepted unless the product owner objects.
- **Needs you:** a UX, product, breaking-contract or destructive-data choice, or options that cost very different amounts. The eight are listed, in the order they block the plan, under [Decide in the session](../step-10-admin-operations.md#decide-in-the-session).

**Scope rule (PO 2026-12-09):** the platform starts from scratch. Any question or flow that imports legacy data is dropped (U17, and the bot's legacy-files import of the manager's alert channel and alert users); "copy from the last event" means a platform event only. The legacy's *code and tests* are still ported where the pack says so.

Words used here: a **part** is one of the stack's containers (a module, or a shared service such as Postgres) as admin's Health checks it; a **subject** is what an alert is about (a part, a screen, the event's bot); an **incident** runs from the moment a subject is confirmed not ok until it is ok again; an **audience** is who hears about it (the platform's superadmins, or one event's crew).

## The step (P)

### P1. The direction
- **A. The manager, ported:** canccumanager's rules inside admin's Health page, alerts to the bot, ack and mute, and a superadmin restart button; series and venues as plain forms.
- **B. The control room:** an operations console with on-call rotas, escalation chains, runbooks, log search, metrics graphs and maintenance windows.
- **C. The calm crew desk:** problems in plain words with the next step, one voice per audience, fixes that try themselves first, and the next event started from the last one in one guided flow.
- **Recommendation: C.** See [Three directions](../step-10-admin-operations.md#three-directions).
- **Status · Needs you:** steps 3–7 built toward C: Health speaks in words with "What to check" ([health_view.py](../../../modules/admin/src/lanstage_admin/health_view.py)), the bot edits its living messages in place, Screen's fixes are typed commands, and the [control room pack](../admin-control-room.md) leaves "needs you" to this step. **Recommendation: C, unchanged.** It needs you because every other answer follows from it.

### P2. The issue set
The epic (#62) has no children yet; the pack proposes five ([Proposed issue changes](../step-10-admin-operations.md#proposed-issue-changes)).
- **A.** One issue per roadmap bullet (operations; series and clone; venue profile).
- **B.** Five issues: alerts and incidents; the bot's relay and `/platform status`; fixes (the executor and auto-fix); the next event (series and clone); venues.
- **C.** Two: operations, and series with venues.
- **Recommendation: B.** Each is a whole capability and the risk classes differ; the planner bundles them into packages.
- **Status · Recommended:** B, reshaped by the build: the Discord issue is no longer blocked (the bot module is built, [#121](https://github.com/Tammilanit/canccuplatform-next/issues/121)); venues shrink to the superadmin's pages and `crew_notes` (each event's venue info and its copy are built, U15); #744 and #749 join the step ([overlaps](../step-10-admin-operations.md#overlaps-decided-once)). The issues and the ids each carries: [Proposed issue changes](../step-10-admin-operations.md#proposed-issue-changes).

### P3. The exit criterion
The roadmap's: "an alert reaches Discord and can be acked".
- **A.** As written, checked by hand.
- **B.** Made checkable on the demo stack: stopping a part opens an incident, the fake Discord gets the alert, its Acknowledge button acks it, the reminder stops, and the recovery edits the message; plus the next event cloned from the demo event with every part reporting done.
- **C.** B without the clone.
- **Recommendation: B.** The step's second half ("the next event starts from the last one") needs a check too.
- **Status · Recommended:** B, run as the [gate's test slots](../step-10-admin-operations.md#the-step-10-gate): the stack smoke against the built `fake-discord` container, a live Test Cup from the tournament test-run command ([#1041](https://github.com/Tammilanit/canccuplatform-next/issues/1041)) for the restart guard, and the copy slot only if P4 keeps the next event in this step.

### P4. Series and clone overlap with the Go-public track
The tenants part of series and clone is #150 (Go public), which waits for the central sign-in (#52).
- **A.** Step 10 builds the admin side (the flow, the orchestration, the modules' clone parts) and waits for #150 for the tenants part.
- **B.** Step 10 takes series and clone out of #150 and builds both.
- **C.** Step 10 drops series and clone; Go public does all of it.
- **Recommendation: A.** #150 already holds the tenants part; the next-event issue is blocked by it, and the alerts issues are not, so the step can start without it.
- **Status · Needs you:** updated. [#150](https://github.com/Tammilanit/canccuplatform-next/issues/150) and [#52](https://github.com/Tammilanit/canccuplatform-next/issues/52) are both still open and blocked; every superadmin session fails closed until [#52](https://github.com/Tammilanit/canccuplatform-next/issues/52) ([auth.py](../../../modules/admin/src/lanstage_admin/auth.py)). Since the pack, the bot's clone ([clone.py](../../../modules/bot/src/lanstage_bot/clone.py)) and the tournament's ([clone.ts](../../../modules/tournament/src/clone.ts)) are built; tenants' is not. Options: **A** as above, the next-event and venues issues wait inside step 10 and its checkpoint waits for them; **A2** step 10 closes on alerts, Discord, fixes and the crew desk, and the next-event and venues issues go to the Go-public track's order, after [#150](https://github.com/Tammilanit/canccuplatform-next/issues/150); **B**, **C** as above. **Recommendation: A2:** the exit "an alert reaches Discord and can be acked" needs nothing from [#52](https://github.com/Tammilanit/canccuplatform-next/issues/52), and a step held open by another track's blocker stalls its checkpoint. It needs you because it changes what the step 10 checkpoint shows.

### P5. Risk classes
- **A.** Everything normal (docs and features inside admin).
- **B.** As the merge rules read: alerts and incidents high (new rights), the bot's relay high (rights through Discord, a webhook secret), fixes high (`deploy/`, a privileged sidecar), the next event high (role-only rights, tenancy), venues high (venue addresses gate screens and admin access).
- **Recommendation: B.** The planner may still bundle related high issues into one package (one accept).
- **Status · Recommended:** B stands. If P4 is A2, the next-event and venues issues keep their high class in the Go-public track.

### P6. What waits for step 14
Step 14 holds pre-flight checks, the outside watchdog and backup.
- **A.** Keep them in step 14; step 10 only links to them.
- **B.** Pull the pre-flight check into step 10 (it reads the same facts).
- **Recommendation: A.** Lean scope; a `Roadmap note:` says the pre-flight check can reuse the alert kinds.
- **Status · Recommended:** replaced by the [overlap table](../step-10-admin-operations.md#overlaps-decided-once): one owner per item, nothing in both steps.

## Who uses it and how (U)

### U1. Who opens Health and acts on alerts
Today Health opens with `admin.settings.read`.
- **A.** Keep it: whoever reads settings sees Health and acts.
- **B.** New rights: `admin.health.read` (Health and incidents), `admin.alerts.ack`, `admin.alerts.mute` and `admin.alerts.write` (alert settings), with a preset `on_duty` that grants the first three.
- **C.** Event admins only.
- **Recommendation: B.** A crew member on duty should ack a dark screen without seeing the settings.
- **Status · Recommended:** B, on the built presets: `on_duty` joins `screen_crew`, `moments_crew`, `tournament_lead` and `tournament_crew` in [presets.py](../../../modules/admin/src/lanstage_admin/presets.py) ([#965](https://github.com/Tammilanit/canccuplatform-next/issues/965)). Every role that holds `admin.settings.read` today also gets `admin.health.read`, so nobody loses Health. Additive rights; no clash with #746's settings rights.

### U2. What event crew see of the platform
On one shared stack a part serves every event (TI1).
- **A.** Every part, as the built page shows it today.
- **B.** The event's own facts (its screens, its bot, its food, its storage) and one coarse platform word (ok, slow, down) without internals.
- **C.** Only the event's facts.
- **Recommendation: B,** from TI1: the crew learns that a problem is not theirs to fix, and nothing about other events leaks.
- **Status · Needs you:** the built Health shows every part, with its version, answer time and log name, to anyone with `admin.settings.read` ([health_view.py](../../../modules/admin/src/lanstage_admin/health_view.py)). B takes that away from event crew. Options A, B, C as above. **Recommendation: B** with D18 A. It needs you because it removes something organisers see today.

### U3. Who hears an alert in Discord
- **A.** The event's alert channel only.
- **B.** The alert channel, mentioning one role (for example "Crew on duty") for down alerts.
- **C.** The channel plus a DM to each crew member marked on duty.
- **Recommendation: B.** One place, one ping; who is on duty stays a Discord role the crew already manages. C adds an on-duty state the platform would have to keep.
- **Status · Needs you:** nothing built: the bot has no alert channel or role ([004_purposes.sql](../../../modules/bot/migrations/004_purposes.sql)). Options A, B, C as above. **Recommendation: B**, the channel and the role as two bot purposes (D4). It needs you because it decides whose phone rings at 3 a.m.

### U4. Who may ack
- **A.** Anyone who can press the button in the channel.
- **B.** A person whose Discord account is a platform user holding `admin.alerts.ack` in that event.
- **C.** Event admins only.
- **Recommendation: B.** The actor is a signed-in user, never a self-declared name (legacy P6).
- **Status · Built:** the acting token answers how: admin maps the Discord id to its user and gives the module's rights only ([admin.md, The acting token](../../../contracts/admin.md#the-acting-token)). B holds as a token for module `admin` that carries `admin.alerts.ack` (U1).

### U5. What ack means
- **A.** As in the legacy: it stops the reminders of this incident; the first ack stands; the recovery is still posted.
- **B.** A also closes the incident.
- **Recommendation: A.** Ack says "someone is on it", not "it is fixed".
- **Status · Recommended:** A stands.

### U6. Mute: for how long
- **A.** 15 min, 1 h, until 06:00, until the event ends; never forever.
- **B.** Any time, also forever (legacy).
- **Recommendation: A.** A mute that never ends is how a real outage goes unseen. The legacy's cast relay was muted forever because it was not deployed; a part that is not deployed is not watched at all here.
- **Status · Recommended:** A stands; "until the event ends" reads the event's end from tenants.

### U7. Mute: what it silences
- **A.** One subject (a screen, a part, the bot): no alerts, no reminders, no auto-fix, with an optional note.
- **B.** A whole alert kind (all screens).
- **C.** Both.
- **Recommendation: C,** with kinds muted only from Alert settings (an organiser's choice) and subjects from the incident (a crew member's).
- **Status · Recommended:** C stands.

### U8. Venue staff
In step 5 the product owner chose B: venue staff get nothing of their own.
- **A.** The same here: venue staff who help are crew members with a preset (`screen_crew`, `on_duty`).
- **B.** A venue role that sees every alert about the venue's screens, across events.
- **Recommendation: A.** One kind of person per event; the venue's lasting facts are in the venue profile.
- **Status · Built:** decided in step 5 (B) and built as crew presets ([presets.py](../../../modules/admin/src/lanstage_admin/presets.py), [#965](https://github.com/Tammilanit/canccuplatform-next/issues/965)); `on_duty` joins them (U1).

### U9. Attendees
- **A.** Nothing of operations: a feature that is down shows its own state on its own page (Food says ordering is paused).
- **B.** A public status line in the hub.
- **Recommendation: A.** Attendees need the feature, not the incident.
- **Status · Recommended:** A stands: each built feature shows its own state on its own page (Food says ordering is paused).

### U10. The superadmin
- **A.** A Stack health page on the superadmin hostname: every part, platform incidents, fixes and logs; platform alerts to a platform channel.
- **B.** The superadmin uses each event's Health page through support windows.
- **Recommendation: A** (TI3, TE4, TE5): platform alerts never go to a tenant's channel.
- **Status · Recommended:** A, updated: Stack health is the one platform page; step 14's platform rows (backups, drills, the watchdog, the release, the laptop) go on it instead of a Health tab ([overlaps](../step-10-admin-operations.md#overlaps-decided-once)). It waits for [#52](https://github.com/Tammilanit/canccuplatform-next/issues/52): admin answers `superadmin: false` until then.

### U11. Who starts the next event
- **A.** As the contract has it: the superadmin creates the event in the series (it needs a hostname); an event admin of both events then copies from the last one.
- **B.** An event admin creates the next event themselves.
- **Recommendation: A.** Hostnames and venues are the superadmin's; the flow makes it one step for each.
- **Status · Recommended:** A stands. Scope rule (PO 2026-12-09): the last event is a platform event only, never a legacy one.

### U12. What a copy takes
- **A.** Every part's clone, all or nothing.
- **B.** A list of parts, each on by default, any of which can be left out.
- **Recommendation: B.** An event may want last year's run of show but a new theme.
- **Status · Recommended:** B stands; the source is a platform event only (scope rule): nothing is imported from the legacy.

### U13. Who runs a clone
Today the contract says "the admin client then runs each module's clone".
- **A.** The browser calls each module in turn.
- **B.** Admin runs it as a job on the server: progress per part, safe to close the tab, retry of a failed part.
- **Recommendation: B.** A closed laptop lid must not leave half an event; this adds an admin endpoint (additive).
- **Status · Needs you:** updated. The contract still says "the admin client then runs each module's clone". Built since: the bot's clone, and the tournament's with its own crew page `/tournament/crew/clone` ([clone.ts](../../../modules/tournament/src/clone.ts)); pizza and moments copy on `tenants.tenant.cloned`. Options A, B as above, and **C:** no orchestration, each module keeps its own copy page as the tournament does. **Recommendation: B;** the tournament's page stays for copying one cup. It needs you because the costs differ (B adds an admin job, an endpoint and a progress page; C is nearly free but leaves the copy to the organiser, part by part) and it changes the contracted flow (additively).

### U14. Dates
- **A.** The shift is the new event's start less the source's; shown, and editable.
- **B.** Each part asks.
- **Recommendation: A.**
- **Status · Recommended:** A stands.

### U15. Who edits the venue profile
- **A.** The superadmin (as contracted); event admins edit their event's copy and can copy again.
- **B.** Event admins may also save their copy back to the venue.
- **Recommendation: A.** One owner for the venue's lasting data; an event's edits are for that event.
- **Status · Built:** venues are the superadmin's ([venues.py](../../../modules/tenants/src/lanstage_tenants/venues.py)); each event's venue info is its own copy with read, edit and "copy again" ([venue_info.py](../../../modules/tenants/src/lanstage_tenants/venue_info.py)), shown on admin's Event page ([event_venue.py](../../../modules/admin/src/lanstage_admin/event_venue.py)). A is what is built.

### U16. `/platform status`
- **A.** In an event's guild: the event's view, for crew with `admin.health.read`; in the platform guild: the stack, for superadmins. Answers only the asker (ephemeral).
- **B.** Public answers in the channel.
- **Recommendation: A** (TD1).
- **Status · Recommended:** A stands; not built (no `/platform` command). The event's view acts with an acting token for module `admin` (U4).

### U17. The legacy LAN reset (D16)
It cleared the bot's stats and trends between events.
- **A.** Drop it: each event is its own tenant, so the next event starts empty.
- **B.** Keep a "clear test data" action for a draft event.
- **Recommendation: A.** A test run belongs in a draft event of its own.
- **Status · Recommended:** A, dropped, by the scope rule too (PO 2026-12-09): the platform starts from scratch and imports no legacy data.

### U18. On duty
- **A.** No on-duty state in the platform; the Discord role of U3 is it.
- **B.** An "On duty" switch on the crew's phone that routes DMs.
- **Recommendation: A** for step 10; B is a `Roadmap note:` if the role is not enough.
- **Status · Recommended:** A stands; B is a `Roadmap note:`.

## Look and feel (L)

### L1. The Health page
- **A.** Health keeps its name and place; three tabs: Now, History, Alert settings ([mockup 02](02-health-needs-you.svg)).
- **B.** A new "Operations" menu item beside Health.
- **Recommendation: A.** The menu's "Health 1 down" note is built and known.
- **Status · Recommended:** A, updated: the control center and the crew desk ([#744](https://github.com/Tammilanit/canccuplatform-next/issues/744), now in this step) show the same "needs you" list from the same incidents read, at most four rows; Health stays the full page ([admin-control-room.md](../admin-control-room.md)).

### L2. An incident in words
- **A.** Each alert kind has a written title, a "what still works" line and a "what to check" list, with the facts filled in.
- **B.** The raw check name and message (legacy `<check>: <message>`).
- **Recommendation: A,** with the raw text one click away for the superadmin.
- **Status · Recommended:** A, grown from what is built: Health's "What it says", what a down part means and "What to check" per part ([health_view.py](../../../modules/admin/src/lanstage_admin/health_view.py)).

### L3. The incident page
- **A.** A timeline (opened, told, reminded, acked, fixes tried, recovered), the actions and "what to check" ([mockup 03](03-incident.svg)).
- **B.** Only the card.
- **Recommendation: A.**
- **Status · Recommended:** A stands.

### L4. The Discord message
- **A.** One message per incident, edited in place as it changes (open, acked by whom, recovered after how long); reminders as replies under it.
- **B.** A new message for every change (legacy).
- **Recommendation: A** ([mockup 04](04-discord.svg)): the channel reads as a list of incidents, not a log.
- **Status · Recommended:** A, as the bot already works: its living messages are edited in place and move with the binding (bot README, link 4 of #122).

### L5. Buttons on the message
- **A.** Acknowledge, Mute 1 h, Open in admin.
- **B.** Acknowledge only.
- **Recommendation: A.**
- **Status · Recommended:** A; the buttons carry the bot's built signed custom ids ([components.py](../../../modules/bot/src/lanstage_bot/components.py)).

### L6. A new incident while Health is open
- **A.** The card appears, the tab title shows "(1)", no sound.
- **B.** A chime.
- **Recommendation: A.** The venue is loud; Discord pings phones already.
- **Status · Recommended:** A; Health already refreshes itself every 10 s.

### L7. The copy flow
- **A.** One page with four steps: from, dates, parts, run; then a result per part ([mockup 10](10-copy-from-last.svg)).
- **B.** A wizard of separate pages.
- **Recommendation: A.**
- **Status · Recommended:** A stands; the tournament's copy page is the built one-page form.

### L8. The superadmin console
- **A.** The same shell with a purple "Platform" mark and its own menu, so nobody mistakes it for an event ([mockup 06](06-stack-health.svg)).
- **B.** A plain page.
- **Recommendation: A.**
- **Status · Recommended:** A; [#744](https://github.com/Tammilanit/canccuplatform-next/issues/744) already reserves the shell's "Platform" entry for a superadmin session.

### L9. On a phone
- **A.** Health is in the organiser phone bar for anyone with `admin.health.read`; every page in this step is drawn at 390 px.
- **B.** Desk only.
- **Recommendation: A.** The crew walks the hall with a phone.
- **Status · Built:** every page is drawn and shot at both widths since [amendment 5](../../design/README.md#5--equal-on-pc-and-phone-2026-11-21) ([0032](../../decisions/0032-hub-equal-on-pc-and-phone.md)); B is no longer an option.

### L10. Language
- **A.** Plain English first; Finnish with step 14's language pack.
- **Recommendation: A** (admin's `language` setting).
- **Status · Recommended:** A stands; Finnish is step 14's language pack.

## Data and integrations (D)

### D1. The alert kinds
- **A.** A fixed catalog for step 10: `part_down` and `part_slow` (platform); `screen_dark`, `screen_stuck`, `bot_offline`, `storage_nearly_full` (event); `fix_gave_up` and `fix_blocked` (the subject's audience).
- **B.** Only `part_down`, as the legacy.
- **C.** A rule builder for any check.
- **Recommendation: A** ([mockup 12](12-lifecycle.svg)). A kind is code with tests; more kinds come by issue.
- **Status · Needs you:** nothing built (no alert code anywhere in the stack). Options A, B, C as above. **Recommendation: A;** `bot_offline` reads the built `bot.client.changed` (its `error_code` says why, `token_invalid` and the rest). It needs you because the catalog is what the crew is woken by.

### D2. Timings
- **A.** A part is confirmed after 3 checks in a row (30 s); `part_slow` alerts only after 5 min slow; a screen is dark after 2 min without word; reminders every 30 min; recovery confirmed after 3 checks.
- **B.** The legacy's 2 polls of 30 s for everything.
- **Recommendation: A,** each an event setting where it concerns the event (O7).
- **Status · Recommended:** A, updated: Screen's own offline window is built at 45 s (`offline_after_seconds`, [screen.md](../../../contracts/screen.md)), so `screen_dark` counts its 2 min from `screen.device.offline`.

### D3. Events
- **A.** `admin.alert.opened`, `.changed`, `.reminded`, `.acked`, `.muted`, `.recovered`, on the tenant's stream for event alerts and the platform stream for platform ones; ids and words only, never secrets or log lines.
- **B.** One `admin.alert.changed` with a `state`.
- **Recommendation: A.** Additive in `contracts/admin.md`, shipped with the code (0029).
- **Status · Recommended:** A, named by the built rule `<module>.<noun>.<past-tense verb>` (`scripts/check-event-names`). Platform alerts go on `events:admin`; today only tenants emits platform events ([events.md](../../../contracts/events.md)), so admin becomes a second emitter (additive). Notify's test fixtures use `admin.alert.raised` as a sample trigger; it becomes `admin.alert.opened`.

### D4. Where the alert channel lives
- **A.** On the bot's guild binding: `alert_channel_id` and `alert_role_id` (bot contract, additive); the platform binding for platform alerts.
- **B.** An admin setting holding a channel id.
- **Recommendation: A.** The bot owns Discord ids and checks the channel exists.
- **Status · Recommended:** updated: not columns on the binding. The bot keeps channels and roles as purposes in a fixed catalogue that moves with the binding ([004_purposes.sql](../../../modules/bot/migrations/004_purposes.sql)). **Recommendation:** two new purposes, `alerts` (a channel) and `alert_role` (a role), set on the bot's Channels tab and covered by its setup check (bot contract, additive). Mockup 05's "From the bot's binding · Change in Discord" stays true.

### D5. Ack from Discord
- **A.** The bot calls `POST /internal/admin/alerts/{id}/ack` with the platform user its Discord user maps to; admin checks `admin.alerts.ack`.
- **B.** The button is a link to admin.
- **Recommendation: A,** with B as the fallback message's button (E1).
- **Status · Recommended:** A, simpler than drawn: the bot mints an acting token for module `admin` (built) and calls admin's public ack with it, so no `/internal/admin/alerts/{id}/ack` is needed. B stays the webhook fallback's button (E1).

### D6. The webhook fallback
- **A.** One Discord webhook URL per audience, a secret set in Admin → Integrations like step 5's AI key: write-only, encrypted at rest, last four characters shown, replace and revoke audited.
- **B.** An environment variable (legacy).
- **Recommendation: A** for events; the platform's webhook is the environment variable `LANSTAGE_PLATFORM_ALERT_WEBHOOK` (setup holds it).
- **Status · Recommended:** A, on the built pattern: pizza's and the tournament's reader keys are write-only, sealed with the kit's secrets ([secrets.py](../../../packages/kit-py/src/lanstage_kit/secrets.py)), last four shown, audited ([integrations.ts](../../../modules/pizza/src/pages/integrations.ts)). There is no admin-wide Integrations page yet: the menu's Integrations opens pizza's. The webhook is admin's own secret on that pattern, listed on the same page. `LANSTAGE_PLATFORM_ALERT_WEBHOOK` is asked by `setup/install` and kept in `deploy/.env` like the service key it now generates ([#1062](https://github.com/Tammilanit/canccuplatform-next/issues/1062)); empty means no platform fallback.

### D7. Where incidents live
- **A.** Event incidents in admin's tenant tables under RLS; platform incidents in one global table on the kit's allow-list.
- **B.** All global.
- **Recommendation: A** (0013).
- **Status · Recommended:** A stands.

### D8. Retention
- **A.** Platform health history 90 days (TH6); event incidents for the event's life, with actors as audit references, deleted with the tenant; `personal` data class for the actor ids.
- **B.** Forever (legacy).
- **Recommendation: A.**
- **Status · Recommended:** A stands.

### D9. How admin learns the event's facts
- **A.** From events (`screen.device.offline`/`online`, the bot's client events, the storage count) and a reconcile read every 5 min.
- **B.** By polling each module's API for every event.
- **Recommendation: A.** Cost does not grow with the number of events.
- **Status · Recommended:** A, updated with what is built: `screen.device.online` and `.offline` are emitted once across containers ([health.ts](../../../modules/screen/src/health.ts)) with no consumer yet; `bot.client.changed` (debounced to once a minute) lists admin as a consumer but admin does not read it yet. No storage count event exists: the reconcile read uses `GET /api/tenants/current/storage`.

### D10. The executor
The roadmap: "the executor is designed new".
- **A.** No container executor: Docker restarts crashed containers; admin only reports and sends typed commands to modules (reload a screen, reconnect the bot).
- **B.** A: plus a small `ops` sidecar that alone talks to Docker, through a socket proxy that allows only `restart`, `inspect` and `logs` of containers labelled `lanstage.part`; admin calls it on the internal network with its service identity; superadmin only.
- **C.** A host agent installed by `setup/` (systemd).
- **Recommendation: B** ([mockup 07](07-fixes.svg)). It is the only way to restart a part that is up but wrong, with the Docker socket fenced to three verbs; no free-text command exists anywhere (legacy P13).
- **Status · Needs you:** nothing built: no socket proxy, no sidecar, no `lanstage.part` labels in `deploy/`. Options A, B, C as above. **Recommendation: B.** It needs you because it puts the Docker socket behind a container on the shared VM (security), and A costs a fraction of it.

### D11. The action catalog
- **A.** Typed actions only: screen Identify and Reload (built), bot Reconnect (bot, additive), part Restart and part Logs (the sidecar), and Retry for a failed clone part. Each names its right, its guard and its audit entry.
- **B.** Config-defined commands (legacy).
- **Recommendation: A.**
- **Status · Recommended:** A, updated: screen `reload`, `identify` and `test_pattern` are built ([assignments.ts](../../../modules/screen/src/assignments.ts)). The bot's client backs off by itself (1 s to 5 min), so Reconnect is for after a token fix.

### D12. Logs
- **A.** The superadmin reads a part's last 200 lines through the sidecar, redacted; event crew read none in step 10.
- **B.** Lines tagged with the tenant for event admins (TH5).
- **Recommendation: A;** B is a `Roadmap note:` for step 14's observability.
- **Status · Recommended:** A stands; B is a `Roadmap note:` for step 14's observability.

### D13. Redaction
- **A.** Port the legacy patterns (bearer tokens, `key=value` secrets, webhook URLs, three-part tokens) into both kits, with their tests; applied to log lines and action output.
- **Recommendation: A** (the inventory's "port as is").
- **Status · Recommended:** A stands; neither kit has a redaction helper yet.

### D14. Clone parts
- **A.** Each module that copies something declares a clone part in admin (name, what it copies, its endpoint), like settings declarations; admin's job calls them in order.
- **B.** A fixed list in admin's code.
- **Recommendation: A:** agenda, screen, theming, moments, notify, pizza copy; the bot moves its binding.
- **Status · Recommended:** A, updated: two parts are built (bot, tournament) and four are contracted (tenants, agenda, screen, theming). Pizza and moments copy on `tenants.tenant.cloned` today; each gets the same endpoint part (additive), so one job shape covers every part and reports each result.

### D15. New venue profile fields
- **A.** `crew_notes`: crew-only text (where the fuse box is, who opens the doors), copied in like the rest.
- **B.** Structured contacts with names and phone numbers.
- **C.** Nothing new.
- **Recommendation: A.** B is personal data with no retention story; a name in a note is the venue's to keep short.
- **Status · Recommended:** A stands.

### D16. The venue's screens on the venue page
- **A.** Read from Screen's superadmin device registry: name, current event, online.
- **B.** Not shown.
- **Recommendation: A** ([mockup 11](11-venues.svg)).
- **Status · Recommended:** A; Screen's superadmin registry is built ([registry.ts](../../../modules/screen/src/registry.ts)).

### D17. The next event's dates
- **A.** The superadmin types them; the form offers the same weekday at the series' usual gap.
- **B.** A cadence on the series.
- **Recommendation: A.**
- **Status · Recommended:** A stands.

### D18. The coarse platform word
- **A.** The worst state of the parts this event uses (by its feature flags), shown as ok, slow or down.
- **B.** The worst of all parts.
- **Recommendation: A.**
- **Status · Recommended:** A, where the parts this event uses are the modules switched on (`<module>.enabled` in [flags.yaml](../../../contracts/flags.yaml); the Event page's Modules card, built for pizza and tournament).

## Edge cases and failure (E)

### E1. The bot is down, or is the subject
- **A.** The webhook posts the same words with a link button "Open in admin" (webhooks cannot take button clicks); ack happens in admin ([mockup 13](13-edge-states.svg)).
- **B.** Nothing reaches Discord.
- **Recommendation: A** (legacy F8).
- **Status · Recommended:** A stands.

### E2. No route takes the message
- **A.** The incident shows "not delivered"; admin retries every 5 min, the recovery too (fixes legacy P7).
- **B.** Give up.
- **Recommendation: A.**
- **Status · Recommended:** A stands.

### E3. Admin itself is down
- **A.** Docker restarts it; nobody is alerted until step 14's outside watchdog.
- **B.** A second watcher in another module.
- **Recommendation: A,** and the brief says so plainly.
- **Status · Recommended:** A; the outside watchdog is step 14's ([overlaps](../step-10-admin-operations.md#overlaps-decided-once)).

### E4. Flapping
- **A.** Debounce, and an incident that changed state 4 times in 10 min becomes "keeps changing": one message, no more until it holds 5 min.
- **B.** Debounce only.
- **Recommendation: A.**
- **Status · Recommended:** A stands.

### E5. Deploys
- **A.** Deploy grace: when a part answers with a new version, its incidents wait 3 min before alerting.
- **B.** A manual maintenance switch.
- **Recommendation: A;** the deploy hold already keeps deploys away from live events (0013 item 22).
- **Status · Recommended:** A, updated: the deploy hold is not built (`setup/deploy` has no live-event check, and the dev auto-deploy runs every 2 min) and is step 14's ([overlaps](../step-10-admin-operations.md#overlaps-decided-once)); deploy grace stays here.

### E6. One cause, many parts down
- **A.** When parts fail on the same check (`postgres`, `valkey`), one incident names the cause and the parts it takes.
- **B.** One incident per part.
- **Recommendation: A.**
- **Status · Recommended:** A stands.

### E7. Auto-fix loops
- **A.** The legacy engine: a cooldown, at most 3 tries in 30 min, then one "gave up" alert until the subject recovers; never for a muted subject.
- **Recommendation: A** (its tests are the spec).
- **Status · Recommended:** A stands.

### E8. A restart while an event is live
- **A.** A manual restart warns with each live event's name and what runs there (a takeover, an emergency, a cast) and needs the part's name typed; an automatic one is blocked and says so once (fixes legacy P2, P3 and P4: "blocked" is a timeline entry, not a fake state change).
- **B.** Never while any event is live.
- **Recommendation: A.**
- **Status · Needs you:** updated: the live facts now include a tournament session on the screens (step 7) beside a takeover, an emergency and a cast. Options A, B as above. **Recommendation: A.** It needs you because a restart in a live event can drop what runs in a hall, and B leaves a broken part broken until the event ends.

### E9. A dark screen at night
- **A.** `screen_dark` only while the event is `live` and outside the agenda's quiet hours.
- **B.** Always.
- **Recommendation: A.**
- **Status · Recommended:** A; quiet hours are built as the agenda's `quiet_hours` kind ([agenda.md](../../../contracts/agenda.md)) and already hold Notify's pushes.

### E10. Draft and archived events
- **A.** No event alerts while `draft` or `archived`; their Health still shows the state.
- **Recommendation: A.**
- **Status · Recommended:** A; the lifecycle and `tenants.status.changed` are built ([tenants.md](../../../contracts/tenants.md)).

### E11. A clone part fails
- **A.** Each part is all or nothing; the others stand; Retry runs that part again; a part that answers "already cloned" counts as done.
- **Recommendation: A** ([mockup 10](10-copy-from-last.svg)).
- **Status · Recommended:** A, updated with the built answers: the bot's 409 `already_connected` counts as done when the target's guild is the source's, else as failed with its words; 409 `source_live` is "waits" (E17).

### E12. Ack after recovery, or twice
- **A.** The first ack stands; acking a recovered incident changes nothing (legacy).
- **Recommendation: A.**
- **Status · Recommended:** A stands.

### E13. A Discord user who is no platform user
- **A.** The bot answers only them: "Sign in once at the event's admin to act from Discord."
- **Recommendation: A.**
- **Status · Built:** the bot answers 404 `no_account` and 403 `not_a_member` privately with a sign-in link ([acting.py](../../../modules/bot/src/lanstage_bot/acting.py); [admin.md](../../../contracts/admin.md#the-acting-token)).

### E14. A mute ends while the subject is still not ok
- **A.** A reminder at once, saying it was muted until now.
- **Recommendation: A.**
- **Status · Recommended:** A stands.

### E15. Restarts of admin and several admin containers
- **A.** Incidents, timers and fix counters in Postgres; one alert engine at a time through a Valkey lease (like the bot's clients).
- **Recommendation: A** (0007).
- **Status · Recommended:** A; the bot's Valkey lease is the built pattern ([lease.py](../../../modules/bot/src/lanstage_bot/lease.py)).

### E16. The venue's address changes
- **A.** A `screens_refused` kind when screens of the event are refused by the venue IP check for 2 min, pointing to the emergency switch; Screen emits the fact (additive).
- **B.** Leave it to the crew.
- **Recommendation: A,** if the session keeps it in step 10; otherwise a `Follow-up:`.
- **Status · Recommended:** A, off by default as mockup 05 draws it: since #805 screens default to `internet` access, so the kind matters only where an event restricts it.

### E17. The bot moves while the last event is live
The bot contract's clone moves the source's Discord connection and binding to the new event at once. The next event is usually copied while the last one is still on, or the day after.
- **A.** As contracted: the move happens with the copy, and the live event loses its bot.
- **B.** The move waits until the source is archived (or an admin of both chooses "move now"); the copy says so ([mockup 10](10-copy-from-last.svg)).
- **Recommendation: B.** It changes when the bot's clone runs, not its shape; the session decides whether that is additive (a new `when` on the bot's clone) or a breaking change that needs its own contract PR first.
- **Status · Built:** the bot's clone refuses a live source (409 `source_live`, [bot.md](../../../contracts/bot.md)), so the move waits for the last event to end with no contract change; the copy shows the part as waiting and retries it (mockup 10 as drawn).

## Operations and scale (O)

### O1. Check interval
- **A.** Parts every 10 s (built); event facts from events.
- **Recommendation: A.**
- **Status · Built:** parts every 10 s ([health.py](../../../modules/admin/src/lanstage_admin/health.py)).

### O2. Where the engine runs
- **A.** In admin, beside the Health checks; only Docker access is apart (D10).
- **B.** A new `ops` module.
- **Recommendation: A.**
- **Status · Recommended:** A stands.

### O3. Message caps
- **A.** At most 10 messages per audience per 10 min; past it, one digest message with a count.
- **Recommendation: A.**
- **Status · Recommended:** A stands.

### O4. Audit
- **A.** Ack, mute, unmute, every fix (manual or automatic), alert settings and webhook changes are audited; the action log is the audit log (legacy F13).
- **Recommendation: A.**
- **Status · Recommended:** A; audit entries go through tenants' built `/internal/tenants/audit`.

### O5. The CI check
- **A.** The stack smoke stops one part, waits for the incident, checks the fake Discord's message, acks through the bot's endpoint and checks the recovery.
- **Recommendation: A** (P3).
- **Status · Recommended:** A, in admin's `ci/stack-smoke.sh` against the built `fake-discord` container (`deploy/compose.ci.yml`).

### O6. The platform guild
- **A.** The superadmin binds the shared bot to a platform guild once; platform alerts and `/platform status` live there (bot contract, additive).
- **B.** Only the webhook.
- **Recommendation: A.**
- **Status · Recommended:** A, updated: no platform binding exists yet (bot contract, additive). The superadmin binds it once [#52](https://github.com/Tammilanit/canccuplatform-next/issues/52) gives superadmin sessions; until then platform alerts take the webhook (D6).

### O7. Settings per event
- **A.** Each event kind on or off, its delay, the reminder interval and deploy grace as admin settings with defaults ([mockup 05](05-alert-settings.svg)).
- **Recommendation: A.**
- **Status · Recommended:** A stands.

### O8. A large event
- **A.** Three or more screens of one zone dark at once become one incident ("3 screens in Main hall dark"); one message.
- **Recommendation: A.**
- **Status · Recommended:** A stands.
