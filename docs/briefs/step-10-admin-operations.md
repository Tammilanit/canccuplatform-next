# Step 10 brief: Admin operations

The research pack for the product owner's brainstorming session on [step 10, Admin operations](../roadmap.md#10-admin-operations) (epic #62), issue #167. It follows the [outline of a research pack](README.md#outline-of-a-research-pack) and is built like step 5's ([step-5-pizza.md](step-5-pizza.md)). After this merges, the lead runs the session over as many rounds as it takes, writes the final plan into this brief (`## Plan`) and writes the step's issues; the product owner accepts the plan before any build starts.

**In this pack**
- This file: goal, what was read, what earlier steps already built, how others solve it, three directions and the recommended one, the key flows, port / drop / invent, proposed issues and exit criteria.
- [step-10-admin-operations/questions.md](step-10-admin-operations/questions.md): the question bank, 77 questions in six themes, each with options and a recommendation. Its IDs (U3, D10, …) are used throughout.
- [step-10-admin-operations/](step-10-admin-operations/): 13 SVG mockups, drawn new in the shipped look, with the demo event only. GitHub shows them inline below. Organiser pages are drawn in the dark organiser shell of the [step 4 polish](step-4-polish/README.md), at 1280 px and at 390 px. The superadmin console is the same shell with a purple "Platform" mark. Discord is drawn simply as a chat, not in Discord's own look. Each sheet states its use case under its title. Collections follow design amendment 3 ([grids that scale](../design/README.md#3--grids-scale-with-their-content-2026-11-19)): 18 rem card grids, side panels in a band below, tables where rows are compared.
- **Text fits its boxes.** Every text in every sheet carries a `data-box` (the left and right edge of its box). As for the [grid sheets](../design/grids/README.md), each sheet was rendered in headless Chromium with DejaVu Sans (wider than the shell's system fonts, so a harder test), and no text runs outside its box at the widths drawn.
- **Refreshed 2026-12-09** ([#1070](https://github.com/Tammilanit/canccuplatform-next/issues/1070)): every question re-checked against what steps 3–7 built and given a status line (Built, Recommended or Needs you); the short list below is all the product owner decides; the [overlaps](#overlaps-decided-once) with the control room and step 14 have one owner each; every decision id maps to an issue ([decision trace](#decision-trace-1)); the gate has test slots ([the step 10 gate](#the-step-10-gate-1)). No mockup changed, so no sheet was redrawn: where a recommendation was updated, its sheet still shows it (D4, D5 and E17 checked against sheets 04, 05, 10 and 12).
- **Plan added 2026-12-10** ([#1079](https://github.com/Tammilanit/canccuplatform-next/issues/1079)): the product owner's answers are recorded in [step-10-admin-operations/decisions.md](step-10-admin-operations/decisions.md), and the [Plan](#plan) below the Goal turns them into the step's design: the alert window, the final issue set, the order, the gate and two `plan-*` sheets. The research after it stays as it was, with short pointers where an answer overrode it.

## Decide in the session
**Answered 2026-12-10:** all eight as recommended, and no objection to the rest; see the [Plan](#plan) and its [record](step-10-admin-operations/decisions.md).

The product owner answers only these eight, in this order (the first ones block the plan most). Each is in full, with its options, in the [question bank](step-10-admin-operations/questions.md).

| # | Question | Options | Recommendation | Why it needs you |
|---|---|---|---|---|
| 1 | [P1](step-10-admin-operations/questions.md#p1-the-direction) The direction | A the manager ported · B the control room · C the calm crew desk | **C** | Every other answer follows from it |
| 2 | [P4](step-10-admin-operations/questions.md#p4-series-and-clone-overlap-with-the-go-public-track) Does step 10 wait for #150 and #52? | A wait inside step 10 · A2 step 10 closes on alerts, Discord, fixes and the crew desk; next event and venues follow #150 in the Go-public order · B build #150's part here · C drop | **A2** | It changes what the step 10 checkpoint shows; #52 and #150 are still blocked |
| 3 | [D10](step-10-admin-operations/questions.md#d10-the-executor) The executor | A no container executor · B the fenced `ops` sidecar · C a host agent | **B** | The Docker socket on the shared VM (security); A costs a fraction |
| 4 | [U13](step-10-admin-operations/questions.md#u13-who-runs-a-clone) Who runs a copy | A the browser · B a server job · C each module's own copy page, as the tournament's | **B** | Costs differ a lot; it changes the contracted flow (additively) |
| 5 | [D1](step-10-admin-operations/questions.md#d1-the-alert-kinds) The alert kinds | A a fixed catalog of eight · B `part_down` only · C a rule builder | **A** | It is what the crew is woken by |
| 6 | [U2](step-10-admin-operations/questions.md#u2-what-event-crew-see-of-the-platform) What event crew see of the platform | A every part (today) · B the event's facts and one coarse word · C the event's facts only | **B** | It removes what organisers see on Health today |
| 7 | [U3](step-10-admin-operations/questions.md#u3-who-hears-an-alert-in-discord) Who hears an alert in Discord | A the channel · B the channel and one role on Down · C DMs to who is on duty | **B** | It decides whose phone rings at night |
| 8 | [E8](step-10-admin-operations/questions.md#e8-a-restart-while-an-event-is-live) A restart while an event is live | A warn with each live event and the typed name; automatic ones blocked · B never while any event is live | **A** | A restart can drop what runs in a hall; B leaves a broken part broken |

**Accepted as recommended unless you object:** P2, P3, P5, P6, U1, U4, U5, U6, U7, U8, U9, U10, U11, U12, U14, U15, U16, U17, U18, L1, L2, L3, L4, L5, L6, L7, L8, L9, L10, D2, D3, D4, D5, D6, D7, D8, D9, D11, D12, D13, D14, D15, D16, D17, D18, E1, E2, E3, E4, E5, E6, E7, E9, E10, E11, E12, E13, E14, E15, E16, E17, O1, O2, O3, O4, O5, O6, O7, O8. Of these, U4, U8, U15, L9, E13, E17 and O1 are already answered by the build; P2, P3, P6, U1, U10, L1, L2, L4, D2, D3, D4, D5, D6, D9, D11, D14, D18, E5, E11, E16 and O6 carry an updated recommendation with its reason.

## Overlaps decided once
The control room's parked issues and step 14's readiness, watchdog and backup questions each get one owner. Nothing lives in both steps.

| Item | Owner | What moves, and why |
|---|---|---|
| [#744](https://github.com/Tammilanit/canccuplatform-next/issues/744) `/admin` by role: control center, crew desk, needs you | **Step 10** | Joins step 10 after the alerts issue: its "needs you" list is this step's incidents (L1), and its "Platform" entry opens Stack health (L8). Its tiles' status reads stay as #744 wrote them |
| [#745](https://github.com/Tammilanit/canccuplatform-next/issues/745) every module switched on and off | **Step 14** | The Modules card and the `pizza.enabled` and `tournament.enabled` flags are built (admin's Event page); the rest is per-module polish for step 14's admin pass. Step 10 reads whatever flags exist (D18) |
| [#746](https://github.com/Tammilanit/canccuplatform-next/issues/746) settings by role, a settings right per module | **Step 14** | The admin pass. Step 10's alert settings use their own right, `admin.alerts.write` (U1), so nothing waits for it |
| [#748](https://github.com/Tammilanit/canccuplatform-next/issues/748) event basics, the profile says what a load replaces | **Step 14** | The Event page is built; what is left (the load's words, the save conflict) is the admin pass |
| [#749](https://github.com/Tammilanit/canccuplatform-next/issues/749) People with presence, check-in and one-tap roles | **Step 10** | The crew is how alerts are answered: one tap gives `on_duty` (U1). Last in the step's order; it still waits for the bot's per-person presence read |
| Step 14 readiness (its U3–U5, L1, L2) | **Step 14** | Stays whole in step 14. Its digests are sent through step 10's alert delivery (step 14 U5), and its checks may reuse step 10's alert kinds (a `Roadmap note:`; was this pack's P6) |
| Step 14 "the platform part of Health" (its L3) | **Step 10** | Step 10's Stack health on the superadmin hostname is the platform's one page (U10, L8); step 14 adds its rows (backups, drills, watchdog, release, the laptop) to it instead of a Health tab |
| Step 14 outside watchdog and heartbeat (its D7–D9, U9, E9, E10) | **Step 14** | Admin down (E3) is the watchdog's. It keeps its own webhook (step 14 P6): what must work with the VM gone cannot use step 10's path |
| Step 14 deploy hold (its D12, E11) | **Step 14** | Not built yet; step 10 keeps only the deploy grace (E5) |
| Step 14 backups, restore and drills (#55, its D1–D6, E4, E5) | **Step 14** | Step 10 adds no backup alert kind; the watchdog's heartbeat carries the backup's age |

## Goal
"The crew sees problems and fixes them from admin, and the next event starts from the last one" ([roadmap](../roadmap.md#10-admin-operations)). The roadmap's "In it":
- operations built on the best of canccumanager: debounce, alerts as events consumed by the bot, ack and mute, a restart policy, and an executor designed new;
- event series with clone-the-last-event, and a venue profile built on the venues of the tenants contract ([0022](../decisions/0022-product-vision.md)).

Exit: an alert reaches Discord and can be acked. The epic has no child issues yet: the issue set below is a proposal ([P2](step-10-admin-operations/questions.md#p2-the-issue-set)). *Plan: the final issue set is the [Plan's](#the-final-issue-set); the next event and venues go to the Go-public track (P4 A2).*

## Plan
The product owner answered the refreshed pack on the Admin Operations Decisions page on 2026-12-10: all eight [Decide in the session](#decide-in-the-session) questions as recommended (P1 C, P4 A2, D10 B, U13 B, D1 A, U2 B, U3 B, E8 A), and no objection to the other 69. On U3 the product owner added a note: alerts not 365 days a year, only during the events, or during development phases if needed. The record is [step-10-admin-operations/decisions.md](step-10-admin-operations/decisions.md). This plan turns it into the step's design and issue set. The product owner accepts it by accepting this PR. It bounds the step's build: each issue's Room to design is measured against it ([0026](../decisions/0026-briefs-are-research-packs.md)), not against the pack's recommendations below. The research below this section stays as it was, with short pointers where an answer overrode it.

### Direction
**C, the calm crew desk** (P1), as the pack recommends it ([Recommended direction](#recommended-direction-the-calm-crew-desk)): problems in plain words with the next step; one voice per audience; fixes that try themselves first. Its design principles hold, with principle 6, **quiet by design**, made concrete by the alert window below. Step 10 closes on alerts, Discord, fixes and the crew desk (P4 A2); the next event and venues, the direction's last flow, are written below as tickets for the Go-public track.

### The alert window
The lead's reading of the product owner's note on U3, accepted with this plan. It changes E9 (every crew-facing kind now, not only a dark screen), E10 (draft and archived events fall outside the window by the same rule) and the delivery of D1's kinds:
- **An event's alerts** (every crew-facing kind) are sent only while that event is live and outside its quiet hours (the agenda's `quiet_hours`, built). It is a rule, not a setting: sheet 05's "Quiet during the run of show's quiet hours" switch goes, and the alert settings show the window's line instead ([plan-alert-settings](step-10-admin-operations/plan-alert-settings.svg)).
- **Platform alerts** are sent only while any event on the platform is live, or while the superadmin's **"Alerts on until …"** switch is set, for development phases. The switch names the day it ends, at most 14 days ahead, and ends by itself; setting and clearing it are audited ([plan-stack-health](step-10-admin-operations/plan-stack-health.svg)).
- **Outside the window nothing pings.** Incidents still open, close and show on Health, History and Stack health, marked "not sent: outside the window", and the crew sees them when they look. Reminders and the recovery are not sent either. When the window opens with an incident still open, **one message** is sent for it, not one per missed reminder; an incident that opened and closed outside the window sends nothing.
- The engine, its incidents and auto-fixes run all the time: the window holds only delivery (Discord, the webhook). Mutes, deploy grace and "keeps changing" work as before, inside it.

### What the answers changed
Against the pack's recommendations and flows:
- **P4 A2:** step 10 closes on alerts, Discord, fixes and the crew desk. **The next event** and **venues** go to the Go-public track's order (epic #166), after tenants issue 150 and superadmin issue 52; their tickets are written below, marked for the Go-public track, with those two as their blockers. The gate's slot 4 moves with the next event. The [proposed issue changes](#proposed-issue-changes) and the [order sketch](#order-a-sketch-for-the-planner) below are replaced by this plan's.
- **U13 B:** the copy from the last event is a **server job** in admin: progress per part, safe to close the tab, retry of a failed part; one additive admin endpoint replaces "the admin client then runs each module's clone". The tournament's own copy page stays for copying one cup.
- **D10 B:** the fenced **`ops` sidecar** is the only container with the Docker socket, through a proxy that allows only `restart`, `inspect` and `logs` of containers labelled `lanstage.part`; admin calls it on the internal network with its service identity; superadmin only.
- **U2 B:** event crew see **the event's facts** (its screens, its bot, its food, its storage) and **one coarse platform word** (ok, slow, down; D18 A: the worst of the parts the event's switched-on modules use). The built Health's every-part list moves to the superadmin's Stack health.
- **U3 B:** alerts go to the event's **alert channel**, and **one role** is mentioned on Down; both are bot purposes (D4). Under the alert window above.
- **E8 A:** a **manual restart while an event is live** warns with each live event and what runs there (a takeover, an emergency, a cast, a tournament session on the screens) and asks for the part's **typed name**; an **automatic** one is blocked and says so once, as a timeline entry.
- **D1 A:** the fixed catalog of eight kinds, delivered inside the window.

Every other answer took the pack's recommendation as its status line in the [question bank](step-10-admin-operations/questions.md) reads.

### Mockups
Minimal, two new sheets in [step-10-admin-operations/](step-10-admin-operations/), drawn by the [mockup rules](README.md#outline-of-a-research-pack) from the pack's sheets 05 and 06 with only the window added, demo content only, organiser pages in the shell's type scale, at 1280 px and 390 px. Each was rendered in headless Chromium at its drawn size: no text runs outside its box or the sheet. The pack's sheets stay as drawn; where they differ (05's quiet-hours switch, 06's deploy hold, which is step 14's), these sheets and this plan win.

| File | What it shows | For whom |
|---|---|---|
| [plan-alert-settings.svg](step-10-admin-operations/plan-alert-settings.svg) | Sheet 05 with the window's line ("Alerts are sent while the event is live, outside quiet hours") in place of the quiet-hours switch, on a draft event that sends nothing; desk and phone | organiser |
| [plan-stack-health.svg](step-10-admin-operations/plan-stack-health.svg) | Sheet 06 between events: an incident marked "not sent: outside the window", the "Alerts on until …" switch, setting it with chips and a date picker (at most 14 days), the same row on a phone | superadmin |

![Alert settings with the alert window](step-10-admin-operations/plan-alert-settings.svg)

![Stack health with the alert window](step-10-admin-operations/plan-stack-health.svg)

### The final issue set
Big tickets, one full review each. Each ticket below is the text the lead copies into the tracker after this merges: its title, goal, criteria, out of scope, risk, decisions and mockups. Every ticket keeps the standard Room to design: the criteria are the floor, the bound is this plan. Contract parts are additive and ship with the code that uses them ([0029](../decisions/0029-additive-contracts-ship-with-consumers.md)). Risk follows P5 B. Rules from step 7 for every ticket with a page: organiser pages keep the shell's type scale (#1030), at 1280 px and 390 px, with CI screenshots beside the mockups.

| Ticket | Where | Status |
|---|---|---|
| Superadmin sign-in on the admin hostname | step 10 | new, first |
| Alerts and incidents | step 10 | new |
| Alerts in Discord | step 10 | new |
| Fixes | step 10 | new |
| [#744](https://github.com/Tammilanit/canccuplatform-next/issues/744) `/admin` by role | step 10 | moved in, kept as written |
| [#749](https://github.com/Tammilanit/canccuplatform-next/issues/749) People with presence | step 10 | moved in, kept as written |
| The next event | Go-public track | new, blocked by tenants issue 150 and superadmin issue 52 |
| Venues | Go-public track | new, blocked by superadmin issue 52 |

#### New · feat(admin,tenants): superadmin sign-in on the admin hostname
Added on 2026-12-10, a second round with the product owner ([decisions.md](step-10-admin-operations/decisions.md#the-second-round-superadmin-sign-in-moves-into-step-10)). Without it Stack health, the guarded restart and the log lines, Fixes, the "Alerts on until …" switch and the platform alert channel would ship unusable: admin answers `superadmin: false` for every session until issue 52, and 52 waits for the public domain (#43).
- **Goal:** a superadmin signs in with Discord straight on the superadmin hostname, over Tailscale, and the superadmin-only pages and paths work, with no central sign-in host.
- **Criteria:**
  - [ ] **Discord sign-in directly on the superadmin hostname**, which is Tailscale-only (the edge Caddy and the tailnet guard, as the dev paths use them, #51). The session is bound to the platform, as [admin.md](../../contracts/admin.md#session-and-rights) (Session and rights, Sign-in providers) says, and is made on that hostname with no hand-off code.
  - [ ] **`superadmin` is true** only for such a session of a user with the superadmin flag whose Discord identity has `mfa_enabled` (otherwise 403 `mfa_required`); the kit's `requireSuperadmin` (#250) then lets them in. Every other hostname still answers `superadmin: false`.
  - [ ] **The first superadmin** is set from a shell on the VM (`setup/`), as [tenants.md](../../contracts/tenants.md#superadmin) says. After that `GET`, `PUT` and `DELETE /api/tenants/superadmins`, audited, with `last_superadmin` guarded (the last one cannot be removed).
  - [ ] **Leak tests:** a platform session is refused on a tenant hostname; a tenant session is refused on the superadmin hostname; an identity without `mfa_enabled` is never superadmin.
  - [ ] **Contracts:** additive text only where something is missing. The lead has read the two contracts and expects none; if the worker finds a gap, the PR says which.
  - [ ] **The page:** the sign-in page reuses the dark shell's sign-in look ([step 4 polish](step-4-polish/README.md)); no new mockup. At 1280 px and 390 px, with CI screenshots.
- **Out of scope (stays in issue 52, Go-public track):** the one central sign-in host for every tenant hostname, the one-time hand-off codes, `__Host-` cookies over the public domain, PKCE and the rest of 52's public-exposure list that needs HTTPS on a public name.
- **Risk:** high: sign-in, sessions and rights. It needs the maintainer's accept, for that package only ([Merge rules](../../AGENTS.md#merge-rules)); the contracts already describe it and the changes are additive, which does not lower the class for sign-in code.
- **Decisions:** U10, L8 and [0013](../decisions/0013-multi-tenant-core.md) item 13 (superadmin hardening).
- **Mockups:** none new. Stack health's sheets stand ([06](step-10-admin-operations/06-stack-health.svg), [plan-stack-health](step-10-admin-operations/plan-stack-health.svg)).

#### New · feat(admin): alerts and incidents, the alert window and the crew's Health
- **Goal:** admin notices what is wrong, opens one incident per subject, says it in words the crew can act on, and knows when to tell whom: the engine, the alert kinds, the alert window, the rights, Health for event crew and Stack health for the superadmin. Delivery to Discord is the next ticket; this one emits the events it consumes.
- **Criteria:**
  - [ ] `contracts/admin.md` and `admin.openapi.yaml`: incidents (list, read, history), ack, mute and unmute, the alert settings group, the platform "Alerts on until …" setting, and the `admin.alert.*` events (`opened`, `changed`, `reminded`, `acked`, `muted`, `recovered`; D3), each saying whether it falls in the window; `contracts/events.md` names admin as a second emitter of platform events. Notify's fixtures' `admin.alert.raised` becomes `admin.alert.opened`.
  - [ ] **The engine:** the ported debounce and incident rules with canccumanager's `state` and `alerts` tests as the spec; reminders every 30 min until acked or back; mutes that end (U6, U7); deploy grace, "keeps changing", one cause for many parts, one incident per zone (E4–E6, O8); incidents and timers in Postgres, one engine at a time by a Valkey lease on the bot's pattern (E15). Timings as D2 A, the event's as settings (O7).
  - [ ] **The kinds of D1 A:** `part_down`, `part_slow` (platform); `screen_dark`, `screen_stuck`, `bot_offline`, `storage_nearly_full` (event); `fix_gave_up`, `fix_blocked` (the subject's audience); from the built health checks, the built events (`screen.device.offline` and `.online`, `bot.client.changed`) and the storage read (D9), with the words of L2 grown from Health's built "What to check".
  - [ ] **The alert window** ([the alert window](#the-alert-window)): an event's alerts are delivered only while it is live and outside its quiet hours; platform alerts only while any event is live or while "Alerts on until …" is set (a day at most 14 days ahead, ends by itself, audited, superadmin only). Outside it the incident is kept and marked "not sent: outside the window"; when the window opens with it still open, one message; nothing for an incident that opened and closed outside it. Unit tests for each edge: a draft event, quiet hours starting and ending mid-incident, the switch running out, the last live event ending.
  - [ ] **Rights** `admin.health.read`, `admin.alerts.ack`, `admin.alerts.mute`, `admin.alerts.write` and the `on_duty` preset beside the built presets; every role holding `admin.settings.read` keeps Health (U1). Every ack, mute and settings change audited (O4). Event incidents under RLS, platform incidents in an allow-listed global table (D7); retention (D8).
  - [ ] **Health for event crew** (U2 B, D18 A): Now with "Needs you", the event's own facts, one coarse platform word from the modules switched on; History; Alert settings with the window's line; at 1280 px and 390 px ([02](step-10-admin-operations/02-health-needs-you.svg), [03](step-10-admin-operations/03-incident.svg), [plan-alert-settings](step-10-admin-operations/plan-alert-settings.svg)). Not for attendees (U9).
  - [ ] **Stack health** on the superadmin hostname, read-only: every part, platform incidents with "not sent: outside the window", the "Alerts on until …" switch, room for step 14's rows ([06](step-10-admin-operations/06-stack-health.svg), [plan-stack-health](step-10-admin-operations/plan-stack-health.svg)). The setting's API and audit ship here, and the page works because the superadmin sign-in ticket has merged.
- **Out of scope:** Discord and webhook delivery (alerts in Discord); fixes, actions and logs (fixes); the next event and venues (Go-public track); anything for attendees (U9); a rota or on-duty switch (U18).
- **Risk:** high: new rights, a global table and audit.
- **Decisions:** U1, U2, U5, U6, U7, U9, L1, L2, L3, L6, L9, L10, D1, D2, D3, D7, D8, D9, D18, E3, E4, E5, E6, E9, E10, E12, E14, E15, E16, O1, O2, O4, O7, O8; the alert window.
- **Mockups:** [plan-alert-settings](step-10-admin-operations/plan-alert-settings.svg), [plan-stack-health](step-10-admin-operations/plan-stack-health.svg); the pack's [02](step-10-admin-operations/02-health-needs-you.svg), [03](step-10-admin-operations/03-incident.svg), [05](step-10-admin-operations/05-alert-settings.svg), [06](step-10-admin-operations/06-stack-health.svg), [12](step-10-admin-operations/12-lifecycle.svg) and [13](step-10-admin-operations/13-edge-states.svg) where this plan does not change them.

#### New · feat(bot,admin): alerts in Discord, the webhook fallback and `/platform status`
- **Goal:** an alert reaches the right Discord channel, once, kept current, and can be acked from its button; the webhook carries it when the bot cannot; all inside the alert window.
- **Criteria:**
  - [ ] The bot consumes `admin.alert.*` and posts **one living message per incident** in the `alerts` purpose's channel, edited in place, reminders as replies, the `alert_role` purpose's role mentioned on Down only (U3 B, L4, D4; bot contract, additive: two purposes). Nothing is posted for an alert outside the window; the one message when the window opens is a normal first post.
  - [ ] **Acknowledge** and **Mute 1 h** buttons on the bot's signed ids, acting through an acting token for module `admin` on admin's ack and mute (U4, D5, L5); an unknown user gets the built sign-in answer (E13).
  - [ ] **Platform alerts** to the platform binding (O6, bot contract, additive), as soon as the superadmin sign-in ticket has merged.
  - [ ] **The webhook fallback** per audience as a write-only secret on pizza's reader-key pattern, listed on the Integrations page, with a link button "Open in admin" (D6, E1); `LANSTAGE_PLATFORM_ALERT_WEBHOOK` asked by `setup/install`; "not delivered" and retries every 5 min, the recovery included (E2); message caps (O3).
  - [ ] **`/platform status`:** the event's view and the stack's, private answers (U16).
  - [ ] Admin's `ci/stack-smoke.sh` runs the gate's slot 1 against the built `fake-discord` (O5, P3).
- **Out of scope:** the kinds, their rules and the window's logic (alerts and incidents); DMs to people on duty (U3 C, U18).
- **Risk:** high: rights through Discord, a webhook secret and `setup/install`.
- **Decisions:** P3, U3, U4, U16, L4, L5, D4, D5, D6, E1, E2, E13, O3, O5, O6.
- **Mockups:** the pack's [04](step-10-admin-operations/04-discord.svg) and [08](step-10-admin-operations/08-screen-dark-flow.svg).

#### New · feat(admin,deploy,kit): fixes: the ops sidecar, typed actions and auto-fix
- **Goal:** the crew and the superadmin fix what is wrong with typed, guarded, audited actions, and the platform fixes the common cases itself first, never in a loop.
- **Criteria:**
  - [ ] **The `ops` sidecar** in `deploy/` (D10 B): the only container with the Docker socket, through a proxy that allows only `restart`, `inspect` and `logs` of containers labelled `lanstage.part`; admin calls it on the internal network with its service identity; a test that any other verb or container is refused.
  - [ ] **Typed actions** with their right, guard and audit entry: part Restart and Logs (superadmin), screen Identify and Reload (built commands), bot Reconnect (bot contract, additive), Retry of a copy part when the next event lands (D11). No free-text command anywhere.
  - [ ] **The restart guard (E8 A):** a manual restart while any event is live names each live event and what runs there (a takeover, an emergency, a cast, a tournament session on the screens) and needs the part's name typed; an automatic one is blocked and says so once, as a timeline entry, not a state change.
  - [ ] **The three auto-fix rules** on the ported engine with `autorestart.test.ts` as the spec: a cooldown, at most 3 tries in 30 min, then "gave up"; never for a muted subject (E7). Auto-fixes run outside the alert window too; their "gave up" and "blocked" alerts follow the window like every alert.
  - [ ] **Redaction** in both kits with the legacy tests (D13); the Fixes page and the restart dialog; a part's last 200 lines, redacted (D12) ([06](step-10-admin-operations/06-stack-health.svg), [07](step-10-admin-operations/07-fixes.svg)).
- **Out of scope:** per-event log lines (D12 B, a `Roadmap note:`); host scripts in `setup/`; the deploy hold (step 14).
- **Risk:** high: `deploy/`, a privileged sidecar.
- **Decisions:** D10, D11, D12, D13, E7, E8.
- **Mockups:** the pack's [06](step-10-admin-operations/06-stack-health.svg) (the guarded restart) and [07](step-10-admin-operations/07-fixes.svg).

#### Moved in · #744 `/admin` by role: the control center, the crew desk and module desks
Kept as written ([overlaps](#overlaps-decided-once)), after the alerts ticket: its "needs you" list reads the incidents (L1), its "Platform" entry opens Stack health (L8).
- **Risk:** normal. **Decisions:** none of its own (L1 and L8 are the alerts ticket's).

#### Moved in · #749 People with presence, check-in and one-tap roles
Kept as written; its one-tap roles grant the crew presets, `on_duty` included (U1, U8). Last in the order; it still waits for the bot's per-person presence read.
- **Risk:** high. **Decisions:** U8.

#### Go-public track · feat(admin): the next event: series pages and copy from the last event
For the Go-public track's order (epic #166), not step 10 (P4 A2). **Blocked by** tenants issue 150 (series and clone) and superadmin issue 52 (superadmin sessions).
- **Goal:** the next event starts from the last one: the superadmin makes the draft in its series, and its admins copy from the last event, part by part, on the server.
- **Criteria:**
  - [ ] The superadmin's Series pages and "New event in this series" filled from the last event; the source is a platform event only (scope rule); the date shift as U14 A ([09](step-10-admin-operations/09-next-event.svg)).
  - [ ] Copy parts declared by each module (D14); **admin's copy job on the server** (U13 B): parts, progress, retry of a failed part, "already cloned" as done, the bot's `source_live` as "waits" (U12, E11, E17); its endpoint in `contracts/admin.md` (additive), replacing the client-run flow.
  - [ ] The missing copy endpoints, each with its module's contract: tenants (issue 150), agenda (contracted), screen (zones, layouts, playlists, schedules), theming (the published theme), moments and pizza (an endpoint beside today's `tenants.tenant.cloned`), notify (topic settings and custom topics); the bot's and the tournament's are built.
  - [ ] "Copy from the last event" with the draft's start card ([10](step-10-admin-operations/10-copy-from-last.svg)); a stack test copying the demo event: every chosen part done, one failed and retried, the bot's part waiting while the source is live (the pack's slot 4).
- **Out of scope:** venues (the next ticket); importing anything from the legacy.
- **Risk:** high: role-only rights and tenancy. If it passes about 10,000 changed lines, the package plan splits it at its links (the job and admin's pages; each module's copy part).
- **Decisions:** P4, U11, U12, U13, U14, L7, D14, D17, E11, E17.
- **Mockups:** the pack's [09](step-10-admin-operations/09-next-event.svg) and [10](step-10-admin-operations/10-copy-from-last.svg).

#### Go-public track · feat(admin): venues and the venue profile
For the Go-public track's order (epic #166), not step 10 (P4 A2). **Blocked by** superadmin issue 52 (superadmin sessions).
- **Goal:** the superadmin keeps each hall's lasting facts in one place, and each event copies them.
- **Criteria:**
  - [ ] The superadmin's Venues pages on the built venues API: addresses with "you are here", house rules, Wi-Fi, floor plan, crew notes, the venue's screens from Screen's built registry, the events at it ([11](step-10-admin-operations/11-venues.svg)).
  - [ ] `crew_notes` in the venue profile and the event's venue info, crew only (tenants contract, additive; D15).
- **Out of scope:** each event's venue info and its "copy again" (built, U15).
- **Risk:** high: venue addresses gate screens and admin access. The planner may put it in one package with the next event (one accept).
- **Decisions:** U15, D15, D16.
- **Mockups:** the pack's [11](step-10-admin-operations/11-venues.svg).

### Out of step 10
- The next event and venues: the Go-public track, after issues 150 and 52 (P4 A2).
- The LAN reset (U17) and any import of legacy data (scope rule).
- Per-event log lines (D12 B), an on-duty switch or rota (U18), a public status line (U9): `Roadmap note:` candidates.
- Pre-flight checks, the outside watchdog, backups and the deploy hold: step 14 ([overlaps](#overlaps-decided-once)).

### Order
| # | Ticket | Risk | Starts after |
|---|---|---|---|
| 1 | Superadmin sign-in on the admin hostname | high | — |
| 2 | Alerts and incidents | high | 1 merged |
| 3 | Fixes | high | 2 merged |
| 3 | Alerts in Discord | high | 2 merged; parallel with fixes |
| 4 | #744 `/admin` by role | normal | 2 merged |
| 5 | #749 People with presence | high | the bot's per-person presence read |
| — | The next event, venues | high | Go-public track: issues 150 and 52 merged |

The superadmin sign-in goes first because Stack health, the restart and log lines, Fixes, the "Alerts on until …" switch and the platform alert channel all need a superadmin session.

Each high package is its own accept; the planner may bundle related high tickets (one accept). It may split a ticket at a link when its package passes the size limit; the order stays.

### The step 10 gate
The exit "an alert reaches Discord and can be acked" (P3 B), run as test slots on the dev server and in CI, with the alert window and the superadmin sign-in:
- **Slot 1, a part down (CI and dev):** Stack health opens signed in as a superadmin over the tailnet, and a member's session is refused there. With the demo event live, admin's stack smoke stops a part; an incident opens; `fake-discord` gets one message; its Acknowledge button acks it as a member with `admin.alerts.ack`; no reminder follows; starting the part again edits the message to "back after N min". **The window:** with no live event and "Alerts on until …" off, a part down opens an incident on Health and `fake-discord` gets nothing; set the switch (or make the event live) while it is still open, and exactly one message follows. On the dev server the same with the event's real alert channel.
- **Slot 2, a dark screen (dev):** a paired demo screen is closed; `screen_dark` opens 2 min after `screen.device.offline`; a stuck one is reloaded by its rule and comes back whole, checked at 1920×1080 and at 2560×1440.
- **Slot 3, a restart during live work (dev):** the tournament's test-run command (#1041) holds the screens on a live phase: `docker compose -f deploy/compose.yml exec -T tournament node dist/test-run-cli.js start --scenario S4 --phase live --crew sim`. A manual restart of `screen` names the demo event and its Test Cup and needs the part's name typed; the auto-fix is blocked once, as a timeline entry. Then `cleanup` ends with `clean`.
- canccumanager's ported tests pass (debounce, alerts, auto-restart, redaction).

The pack's slot 4 (the next event) moves with its ticket to the Go-public track.

### Decision trace
Every question id maps to the ticket that carries it; every id appears once.

| Ticket | Decision ids |
|---|---|
| Superadmin sign-in on the admin hostname | U10, L8, 0013 item 13 (superadmin hardening) |
| Alerts and incidents | U1, U2, U5, U6, U7, U9, L1, L2, L3, L6, L9, L10, D1, D2, D3, D7, D8, D9, D18, E3, E4, E5, E6, E9, E10, E12, E14, E15, E16, O1, O2, O4, O7, O8 |
| Alerts in Discord | P3, U3, U4, U16, L4, L5, D4, D5, D6, E1, E2, E13, O3, O5, O6 |
| Fixes | D10, D11, D12, D13, E7, E8 |
| #749 People | U8 |
| The next event (**Go-public track**) | P4, U11, U12, U13, U14, L7, D14, D17, E11, E17 |
| Venues (**Go-public track**) | U15, D15, D16 |
| Every ticket (its risk line) | P5 |
| No ticket: the step's direction, this issue set, the overlap table, a drop and a note | P1, P2, P6, U17, U18 |

### Roadmap notes
- **The Go-public track** (epic #166) gains the next event and venues, after issues 150 and 52 (P4 A2); step 10's exit and checkpoint no longer wait for them, and the roadmap's step 10 "In it" loses "event series with clone-the-last-event, and a venue profile" to that track.
- **Issue 52 narrows** to the central sign-in host for every tenant hostname, its hand-off codes and the public-exposure list. The superadmin sign-in moved to step 10 (the first ticket above); the rest of 52 waits for issue 51 and the domain (#43).
- **Step 14's digests and checks** reuse step 10's alert delivery and kinds, and follow the same alert window.

## What was read
- **Decisions:** [0022](../decisions/0022-product-vision.md) (series and clone, the venue profile, the superadmin over Tailscale only, the core features), [0027](../decisions/0027-product-decisions-2026-11-07-08.md) (joining, accounts, 12-month anonymisation), [0013](../decisions/0013-multi-tenant-core.md) (items 2, 13, 22, 23, 25, 28, 31, 33, 34: health outside tenant resolution, superadmin hardening, the deploy hold, observability per tenant, GDPR, venues, devices), [0007](../decisions/0007-stateless-containers.md), [0010](../decisions/0010-scope.md) (ssh and the manager's dead-man's switch dropped), [0011](../decisions/0011-hosting-on-remote-vm.md), [0020](../decisions/0020-best-of-old-freely-new.md), [0026](../decisions/0026-briefs-are-research-packs.md) and [0029](../decisions/0029-additive-contracts-ship-with-consumers.md).
- **The roadmap:** [step 10](../roadmap.md#10-admin-operations), step 14 (the outside watchdog, pre-flight checks, observability), the porting table's canccumanager row, and the order changes OC4 (the bot's alert relay and `/platform status` land in step 10) and OC8.
- **Legacy inventories:** [canccumanager](../legacy-inventory/canccumanager.md) (features F1–F18, the API, the alert rules, the 9 test files and 95 tests, known problems P1–P13, the port recommendation and its nine tenancy questions); the [summary](../legacy-inventory/README.md) (flow 8, "Platform alerts"; T-I, "Platform health, alerts and operations", TI1–TI8; TC9, TD1, TE3–TE5, TG6, TH4–TH6; D14 and D16 of the signup site; N2, N15, N24; gap 11); [canccubot](../legacy-inventory/canccubot.md) (the alert DM and its Acknowledge button); the [signup site](../legacy-inventory/signup-site.md) (D16, the LAN reset).
- **The legacy itself** (read-only, through the inventory's file table): canccumanager's debounce state machine, incident rules, reminders, mute, ack, auto-restart engine and guard, redaction patterns, and the tests that pin them.
- **Contracts it builds on:** [admin.md](../../contracts/admin.md) (health, the Health note, settings and their declarations, rights and presets, events), [tenants.md](../../contracts/tenants.md) (venues and the venue profile's copy-in, series and clone, the superadmin, support windows, the audit log, the storage quota, retention, the venue IP check), [screen.md](../../contracts/screen.md) (device health, `screen.device.online` and `.offline`, the flags, the `reload` and `identify` commands, the device registry), [bot.md](../../contracts/bot.md) (one client per application, back-off and refused tokens, its clone that moves the binding), [agenda.md](../../contracts/agenda.md#clone-with-an-event) (the one module clone contracted today; quiet hours), [notify.md](../../contracts/notify.md) (crew and system events never reach phones).
- **Briefs and design:** the [step 5 plan](step-5-pizza.md#plan) (Admin → Integrations and the write-only secret with `admin.integrations.write`, reused here for the webhook), the [step 4 polish](step-4-polish/README.md) (the dark shell), the [design guideline](../design/README.md) with amendment 3 and its [grid sheets](../design/grids/README.md).
- **The epic and its issues:** #62, #167; the related open issues #52 (central sign-in), #150 (series and clone in the tenants module), #124 (guild setup), #121 (the bot module), #644 (the Integrations page).
- **The built admin module:** its [README](../../modules/admin/README.md): the Health view, settings declarations, People and sign-in.

## What earlier steps already built
More of step 10 is in place than the roadmap's text suggests, and some of it waits for other tracks.
- **Health (steps 1 and 3):** admin checks itself and every part every 10 seconds, shows count tiles and every part with "What to check", and every organiser page's menu says "Health 1 down" (#478). It has no history, no ack, no mute and no alerts: it is the page this step grows.
- **Screens (step 3):** each device's health (online within 45 s, last seen, `clock_drift` and `shared_token` flags), `screen.device.online` and `.offline` events, and the typed commands `reload` and `identify` on the push channel. The kiosk restart the legacy did by ssh is a device command here, and the device facts arrive as events.
- **Tenants (step 2b):** venues with addresses and a profile copied into each event, the series and clone rules, the audit log, support windows and the storage quota are contracted. The tenants module's core (#50) is built; users, series and clone are #150, which waits for the central sign-in (#52).
- **Settings:** declarations, groups and the save bar, so alert settings are one more declared group.
- **Secrets in admin:** step 5's plan designs Admin → Integrations, a write-only, encrypted secret with an audit trail, for the AI reader's key (#644). The webhook fallback reuses it.
- **Not built (2026-11-20):** the bot (step 6, #121); the central sign-in (#52), so no session is a superadmin yet; #150; any clone endpoint except the contracted agenda one.

### Since the pack: steps 3–7 (re-checked 2026-12-09)
- **The bot is built** (#121 and #122): one client per application under a Valkey lease, back-off from 1 s to 5 min, `bot.client.changed` with its `status` and `error_code`; purposes for channels and roles that move with the binding (D4); living messages edited in place (L4); signed button ids (L5); the acting token, through which every Discord action carries a platform user's rights and an unknown user gets a sign-in link (U4, D5, E13); the `fake-discord` container in CI's stack (O5); the bot's clone, which refuses a live source (E17). Nothing in it carries alerts yet, and there is no `/platform` command.
- **Admin:** Health words each part with what a down part means and "What to check" (L2); a home page, the Event page with venue info, the Modules card for the two flags, People with "last here" ([admin-control-room.md](admin-control-room.md) in part); crew presets served at `GET /api/admin/rights/presets` (U1, U8); the dev sign-in the test-run tools use. Health is still opened by `admin.settings.read`.
- **Screen:** device health in Valkey (online within 45 s), `screen.device.online` and `.offline` emitted once across containers (D2, D9), `reload`, `identify` and `test_pattern` (D11), the superadmin device registry (D16); the type scale for every box (#1030).
- **Tenants:** venues, each event's venue info with "copy again" (U15), the storage quota with its read, the audit write, the lifecycle. Series, support windows and tenants' clone are still #150's.
- **Tournament:** crew pages, its own clone page, the dev **test-run command** (#1041), which builds, drives and cleans a Test Cup on the dev server, and its cross-module cleanup (#1034). The gate uses it ([test slots](#the-step-10-gate)).
- **Setup:** the boot unit and firewall (#79), the dev auto-deploy with its rollback, and `setup/install` generating `LANSTAGE_SERVICE_KEY` (#1062). There is no deploy hold, no backup, no watchdog and no scheduled cleanup on main; the only cleanup is the dev test run's.
- **Still not built:** any alert, incident, mute or redaction code; a socket proxy or `ops` sidecar; superadmin sessions (#52, admin fails closed); #150. *Plan: the superadmin sign-in moved into step 10, its first ticket (#1301).*

So step 10 can start with the alert engine, the event crew's Health and, now that the bot is built, its Discord half. Its superadmin, series and venue pages wait for the Go-public track ([P4](step-10-admin-operations/questions.md#p4-series-and-clone-overlap-with-the-go-public-track), needs you).

## How comparable products solve it
| Field | What they do | What we take |
|---|---|---|
| **Incident response tools** (paging, on-call) | Group alerts into one incident; ack stops escalation; reminders until acked; a resolve notice; schedules and escalation chains | One incident per subject, ack, reminders, the recovery notice. Not the rotas or chains (U18): the volunteer crew is a Discord role |
| **Chat-ops integrations** | One message per incident, edited in place as it changes; Acknowledge and Resolve buttons; threads for updates | The edited message and its buttons, reminders as replies ([mockup 04](step-10-admin-operations/04-discord.svg), L4) |
| **Uptime monitors and status pages** | Confirm from several checks before alerting; recovery messages; maintenance windows; a public status page | Confirmation over time (D2), recovery, an automatic deploy grace (E5). Not a public status page (U9) |
| **Container orchestrators** | Liveness and readiness probes; restart with back-off; a crash loop is a state of its own | Auto-fix with a wait, a cap and "gave up" (legacy F14); "keeps changing" (E4) |
| **Digital-signage fleet tools** | Offline alerts after a few minutes; remote reboot; a thumbnail of each screen | `screen_dark` after 2 min, Reload and Identify as typed commands; a thumbnail is Screen's later work (N15) |
| **Event platforms** | "Duplicate event" with dates shifted; saved venues; per-part choices of what to copy | Copy from the last event with a date shift and parts to leave out (U12–U14); the venue profile (D15) |

The lesson across them: the good ones **say a problem once and keep that one message current**, **tell the person who can act, in words they can act on**, and **close the loop** with a recovery notice. The legacy did the first only after it cut its own noise (commit `3754623`), never did the second (raw `check: message` text), and lost recovery notices that failed to send (P7).

## Three directions
The same moment in each: 21:31 on Saturday, a Main hall screen has gone dark and the platform's render queue is slow.

![Three directions side by side](step-10-admin-operations/01-directions.svg)

### A · The manager, ported
canccumanager inside admin: Health gets ack, mute and history; alerts go to Discord through the bot, with the webhook as fallback; one restart button; series and venues as plain forms; the browser runs the clone.
- **Attendees:** nothing changes.
- **Organisers and crew:** a Discord post per change with Ack; Health lists every part with its raw check message; mute a part.
- **Venue staff:** nothing; the venue profile is a superadmin form.
- **Superadmin:** the same page as the crew, and a restart button.
- **Trade-offs:** the cheapest, and the legacy's tests are its spec nearly line for line. But it shows every shared part to every event's crew (TI1 says not to), speaks in check names, posts once per change (the noise the legacy already had to cut), and leaves half a clone when a laptop lid closes.
- **Cost: S–M.**

### B · The control room
An operations console: severities, on-call rotas and escalation chains, runbooks per alert, log search and metrics graphs, maintenance windows, a public status page, scripted actions; series with templates and a setup wizard.
- **Attendees:** a public status page.
- **Organisers and crew:** a powerful console, and a rota to keep up.
- **Venue staff:** a venue role with its own alerts.
- **Superadmin:** metrics, logs and runbooks.
- **Trade-offs:** everything a large operation could want, built again for a volunteer crew at a weekend event. It needs a metrics store and a log pipeline (new state, new containers), and its scripted actions bring back the free-text command the inventory flags (P13).
- **Cost: XL.**

### C · The calm crew desk
Problems in plain words with the next step; one voice per audience; fixes that try themselves first; the next event started from the last one in one guided flow.
- **Attendees:** nothing to see. A feature that is down shows its own state on its own page.
- **Organisers and crew:** "Needs you" cards on Health; one Discord post per incident, edited in place and acked from its button; mute for a set time, never forever; "Copy from the last event" with progress per part and retry.
- **Venue staff:** the hall's lasting facts (house rules, Wi-Fi, floor plan, crew notes) in each event's Venue info. Those who help the crew get crew presets.
- **Superadmin:** Stack health; platform alerts in a platform channel; a guarded restart and log lines through a fenced sidecar; series and venues.
- **Trade-offs:** more design than A: words per alert kind, grouping, message edits and a server-side clone job. One privileged sidecar to review. No rota and no metrics.
- **Cost: M–L.**

## Recommended direction: the calm crew desk
**C.** The legacy manager's rules were right and its tests prove it; what hurt was everything around them. It spoke in check names. It showed one event's machines to whoever held a token. It posted every change until someone cut it down. It lost recovery notices, and it let anything on the tailnet restart anything. Its guarded restart could never run, and its confirm dialog never showed. C keeps the rules and fixes exactly those edges. A would ship the edges again behind sign-in. B would turn a weekend crew into an operations team and add two stateful systems to a stack that keeps none.

C also costs less than it looks, because the platform has done much of the groundwork. Health checks every part every 10 seconds already, and Screen reports its devices as events. Reload and identify are typed commands already. The tenants contract already says what a venue holds and what a clone copies. Step 10 joins them up, adds the voice, and gives the next event a button.

**Design principles**
1. **Say it once, keep it current.** One incident per subject, one Discord message per incident, edited in place; reminders reply under it; the recovery always closes it.
2. **Words, then the way on.** Every alert says what is wrong, what still works and what to check, in the event's language; the raw check is one line below, for whoever needs it.
3. **The right ears.** Event problems go to the event's crew; platform problems to the superadmins; nobody sees another event (TI1, TI3).
4. **Fix first, then tell.** A stuck screen reloads and a dropped bot reconnects by itself, each within a wait and a cap. It gives up loudly, never in a loop.
5. **No free text with power.** Every action is typed: it has a name, a right, a guard and an audit entry. The Docker socket is fenced to restart, inspect and logs.
6. **Quiet by design, never by accident.** Mutes end. Quiet hours come from the run of show. A draft event pages nobody. A deploy has a short grace. A flapping subject speaks once. And whatever cannot be delivered says so.
7. **The next event is one flow.** The superadmin makes the draft; its admins copy from the last event, part by part, on the server, with a result for each part.
8. **The venue keeps what lasts.** Each event gets a copy; a venue's change reaches an event only when the event asks for it.

## Key flows
Each flow names its users and its mockup.

### Health: what needs you (event crew)
The built Health page gains a "Needs you" band of incident cards, the event's own parts in words, and one coarse word for the platform ([U2](step-10-admin-operations/questions.md#u2-what-event-crew-see-of-the-platform), [L1](step-10-admin-operations/questions.md#l1-the-health-page), [L2](step-10-admin-operations/questions.md#l2-an-incident-in-words)).

![Health: what needs you](step-10-admin-operations/02-health-needs-you.svg)

### An incident, mute and history (event crew)
The incident's timeline, what to check and what still works; actions that cannot work now say why; mute for a set time with a note; the day's history ([L3](step-10-admin-operations/questions.md#l3-the-incident-page), [U5](step-10-admin-operations/questions.md#u5-what-ack-means), [U6](step-10-admin-operations/questions.md#u6-mute-for-how-long), [U7](step-10-admin-operations/questions.md#u7-mute-what-it-silences)).

![An incident](step-10-admin-operations/03-incident.svg)

### Alerts in Discord (event crew, superadmin)
One message per incident, edited in place, with Acknowledge, Mute 1 h and Open in admin; reminders as replies; the webhook fallback with a link; an unknown Discord user; `/platform status` for an event and for the stack ([U3](step-10-admin-operations/questions.md#u3-who-hears-an-alert-in-discord), [U4](step-10-admin-operations/questions.md#u4-who-may-ack), [L4](step-10-admin-operations/questions.md#l4-the-discord-message), [D5](step-10-admin-operations/questions.md#d5-ack-from-discord), [E1](step-10-admin-operations/questions.md#e1-the-bot-is-down-or-is-the-subject), [U16](step-10-admin-operations/questions.md#u16-platform-status)).

![Alerts in Discord](step-10-admin-operations/04-discord.svg)

### Alert settings (organiser)
Where alerts go (the bot's channel, the role to mention, the fallback webhook as a write-only secret), what alerts and how soon, reminders and quiet hours. *Plan: quiet hours are part of [the alert window](#the-alert-window), a rule and not a switch ([plan-alert-settings](step-10-admin-operations/plan-alert-settings.svg)).* ([D4](step-10-admin-operations/questions.md#d4-where-the-alert-channel-lives), [D6](step-10-admin-operations/questions.md#d6-the-webhook-fallback), [O7](step-10-admin-operations/questions.md#o7-settings-per-event)).

![Alert settings](step-10-admin-operations/05-alert-settings.svg)

### Stack health (superadmin)
Every part with its version and answer time, platform incidents, live events and the deploy hold, and a restart that names the live events it touches and needs the part's name typed. *Plan: Stack health gains the "Alerts on until …" switch, and the deploy hold is step 14's ([plan-stack-health](step-10-admin-operations/plan-stack-health.svg)).* ([U10](step-10-admin-operations/questions.md#u10-the-superadmin), [E8](step-10-admin-operations/questions.md#e8-a-restart-while-an-event-is-live), [L8](step-10-admin-operations/questions.md#l8-the-superadmin-console)).

![Stack health](step-10-admin-operations/06-stack-health.svg)

### Fixes (superadmin)
Three auto-fix rules, the log of every fix by people and by rules, a part's last lines redacted, and a fix that gave up ([D10](step-10-admin-operations/questions.md#d10-the-executor), [D11](step-10-admin-operations/questions.md#d11-the-action-catalog), [D12](step-10-admin-operations/questions.md#d12-logs), [E7](step-10-admin-operations/questions.md#e7-auto-fix-loops)).

![Fixes](step-10-admin-operations/07-fixes.svg)

### A screen goes dark, end to end (venue, crew, everyone)
The exit criterion as a story: the hall, the Discord ping, the ack on a phone, the kiosk finding its way home, the recovery ([P3](step-10-admin-operations/questions.md#p3-the-exit-criterion), [D2](step-10-admin-operations/questions.md#d2-timings)).

![A screen goes dark](step-10-admin-operations/08-screen-dark-flow.svg)

### The next event (superadmin)
*Plan: the Go-public track's (P4 A2).* A series and its events; "New event in this series" filled from the last one; the new draft's first page for its admins ([U11](step-10-admin-operations/questions.md#u11-who-starts-the-next-event), [D17](step-10-admin-operations/questions.md#d17-the-next-events-dates)).

![The next event](step-10-admin-operations/09-next-event.svg)

### Copy from the last event (event admin)
*Plan: the Go-public track's (P4 A2).* From, dates, parts, run; progress per part on the server; one failed part retried alone; Discord's move waiting for the last event to end ([U12](step-10-admin-operations/questions.md#u12-what-a-copy-takes), [U13](step-10-admin-operations/questions.md#u13-who-runs-a-clone), [U14](step-10-admin-operations/questions.md#u14-dates), [D14](step-10-admin-operations/questions.md#d14-clone-parts), [E11](step-10-admin-operations/questions.md#e11-a-clone-part-fails), [E17](step-10-admin-operations/questions.md#e17-the-bot-moves-while-the-last-event-is-live)).

![Copy from the last event](step-10-admin-operations/10-copy-from-last.svg)

### Venues (superadmin, event admin)
*Plan: the Go-public track's (P4 A2).* A venue's addresses with a "you are here" check, its screens, house rules, Wi-Fi, floor plan and the new crew notes; venues on a phone; an event's Venue info copying the hall's profile again ([U15](step-10-admin-operations/questions.md#u15-who-edits-the-venue-profile), [D15](step-10-admin-operations/questions.md#d15-new-venue-profile-fields), [D16](step-10-admin-operations/questions.md#d16-the-venues-screens-on-the-venue-page)).

![Venues](step-10-admin-operations/11-venues.svg)

### The lifecycle and who hears what (everyone, implicitly)
The incident's states, the alert kinds with their audience, delay and fix, and the events admin emits ([D1](step-10-admin-operations/questions.md#d1-the-alert-kinds), [D3](step-10-admin-operations/questions.md#d3-events)).

![The lifecycle](step-10-admin-operations/12-lifecycle.svg)

### Edge states (event crew, superadmin)
Not delivered, one cause for many parts, deploy grace, keeps changing, several screens in one zone, a draft event, admin itself down, a mute that ends while still dark ([E2](step-10-admin-operations/questions.md#e2-no-route-takes-the-message)–[E14](step-10-admin-operations/questions.md#e14-a-mute-ends-while-the-subject-is-still-not-ok), [O8](step-10-admin-operations/questions.md#o8-a-large-event)).

![Edge states](step-10-admin-operations/13-edge-states.svg)

### Every mockup
| File | What it shows | For whom |
|---|---|---|
| [01-directions.svg](step-10-admin-operations/01-directions.svg) | The three directions side by side | the session |
| [02-health-needs-you.svg](step-10-admin-operations/02-health-needs-you.svg) | Health with incident cards, the event's parts, muted and fixed panels; desk and phone | event crew |
| [03-incident.svg](step-10-admin-operations/03-incident.svg) | An incident's page, on a phone, the mute sheet, the day's history | event crew |
| [04-discord.svg](step-10-admin-operations/04-discord.svg) | The edited message, a reminder reply, the webhook fallback, an unknown user, `/platform status` | event crew, superadmin |
| [05-alert-settings.svg](step-10-admin-operations/05-alert-settings.svg) | Where alerts go, what alerts, reminders; desk, phone, replacing the webhook | organiser |
| [06-stack-health.svg](step-10-admin-operations/06-stack-health.svg) | Every part, platform incidents, the guarded restart; desk and phone | superadmin |
| [07-fixes.svg](step-10-admin-operations/07-fixes.svg) | Auto-fix rules, the fix log, a part's redacted lines, a fix that gave up | superadmin |
| [08-screen-dark-flow.svg](step-10-admin-operations/08-screen-dark-flow.svg) | A dark screen from the hall to Discord to a phone and back, on a time line | venue, crew |
| [09-next-event.svg](step-10-admin-operations/09-next-event.svg) | A series, the new event form, the new draft's first page | superadmin, event admin |
| [10-copy-from-last.svg](step-10-admin-operations/10-copy-from-last.svg) | Copy from the last event: the page, running, done with one part failed | event admin |
| [11-venues.svg](step-10-admin-operations/11-venues.svg) | A venue's page, venues on a phone, an event's Venue info copying again | superadmin, event admin |
| [12-lifecycle.svg](step-10-admin-operations/12-lifecycle.svg) | Incident states, the alert kinds and who hears them, the events | everyone |
| [13-edge-states.svg](step-10-admin-operations/13-edge-states.svg) | Eight edge states at card size | event crew, superadmin |

## Port, drop or invent
Each with its reason ([0020](../decisions/0020-best-of-old-freely-new.md)). The legacy's names are canccumanager's (F1–F18, P1–P13) unless noted.

### Port as is (code and its tests, with clock and storage injected)
| Legacy | Where it goes | Why |
|---|---|---|
| F2 the debounce state machine (`state.ts`) and `state.test.ts` | admin's alert engine | Pure, small, tested; the counts become settings (D2) |
| Log redaction (`redactLine` and its four patterns) and its tests | both kits (D13) | Pure and generic; every log view and action output needs it |
| F7 and F9 the incident rules and reminders, with `alerts.test.ts` (29 tests) as the spec | the alert engine | Start, first escalation, recovery, reminders every 30 min, silenced by ack: the rules that held at real events, after the noise cut |
| F14 the auto-restart engine (trigger, cooldown, cap per 30 min, gave up, fail-closed guard) and `autorestart.test.ts` | the auto-fix rules (D11) | The engine is sound; it now runs on typed actions and receives its facts |

### Port with changes
| Legacy | Becomes | Why |
|---|---|---|
| F1 polling five tailnet health URLs every 30 s | admin's built checks every 10 s, plus event facts from events (D9) | The kit's health shape is already there; events scale with the number of events |
| F3 state-change rows | incidents in Postgres, per event under RLS or global (D7), and `admin.alert.*` events (D3) | The bus and tenancy |
| F8 the bot's `POST /alert`, the webhook as fallback | the bot consumes `admin.alert.*`; the webhook is a per-audience secret (D6) | Alerts as events (roadmap); a secret has its own home |
| F6 ack and F10 mute, by `X-Caller` | signed-in users with `admin.alerts.ack` and `.mute`; mutes end (U6) | P6; a forever mute hides outages |
| F5 the status API | the admin contract's incidents API and `/platform status` | The shapes are a fair start (inventory) |
| F4 the status page | Health (event) and Stack health (superadmin) | TI1; fixes P1 (the confirm dialog that never ran) |
| F12 and F13 the ssh action catalog and its log | typed actions; the log is the audit log (D10, D11, O4) | P13: no free-text remote command |
| F11 journald over ssh | a part's last lines through the sidecar, redacted (D12) | Containers log to the runtime |
| The kiosk restart by an ssh script on the venue laptop | Screen's `reload` command and the "Reload a stuck screen" rule | Devices are Screen's (built) |
| The live-cast guard (two vocabularies, P3) | one guard reading live facts: a Moments takeover or emergency, a cast | P2: the facts never arrived |
| Signup site D16, the LAN reset | dropped (U17) | Each event is its own tenant |

### Drop
| Legacy | Why |
|---|---|
| F15 and F16 the heartbeat push to the signup site | 0010 drops the dead-man's switch; step 14's outside watchdog replaces it (E3) |
| The hosted worker's log source | The signup site stays outside (0005) |
| The cast relay's entry and its forever mute | Cast is its own track; a part not deployed is not watched |
| Bearer tokens and `X-Caller` | Sign-in and the kit's service identity |
| F17 the tailnet-only bind, F18 the systemd unit | Caddy, Compose and the superadmin hostname over Tailscale |
| A post for every state change | Cut in the legacy already (`3754623`); one edited message instead (L4) |
| Importing the manager's alert channel and alert users (the bot's legacy-files list names them "for step 10") | Scope rule (PO 2026-12-09): the platform starts from scratch; an event sets its alert channel and role fresh (D4) |

### Invent
| New | Why |
|---|---|
| Alert kinds with words, "what still works" and "what to check" (D1, L2) | Plain words, so the crew can act on them |
| Event and platform audiences, with a coarse platform word for event crew (U2, U10) | TI1 and TI3; no event sees another |
| One Discord message per incident, edited in place, reminders as replies (L4) | Say it once, keep it current |
| An alert role to mention (U3) | One ping, kept in Discord |
| Mutes that end, and kind mutes in settings (U6, U7) | Quiet by design |
| Deploy grace, "keeps changing", one cause for many parts, one incident per zone (E4–E6, O8) | The storms the legacy met |
| Not-delivered state and retries, the recovery included (E2) | P7 |
| The `ops` sidecar fenced to restart, inspect and logs (D10) | Fixing a part that is up but wrong, without a free-text command |
| Rights `admin.health.read`, `admin.alerts.ack`, `admin.alerts.mute`, `admin.alerts.write` and the `on_duty` preset (U1) | A crew member acks without settings rights |
| Copy from the last event as a server-side job with parts, progress and retry (U12–U14) | A closed tab never leaves half an event |
| Declared clone parts (D14) | Each module says what it copies |
| Discord's move that waits for the last event to end (E17) | A live event keeps its bot. Built since: the bot's clone refuses a live source; the copy only shows it waiting |
| Crew notes in the venue profile (D15) | What the crew always asks the caretaker |
| "You are here" on a venue's addresses | A wrong prefix locks a hall's screens out |

## Proposed issue changes
*Plan: replaced by the [Plan's final issue set](#the-final-issue-set) and [order](#order); the next event and venues below go to the Go-public track (P4 A2).*

The epic has no child issues; these are proposed for the session ([P2](step-10-admin-operations/questions.md#p2-the-issue-set)), refreshed 2026-12-09 against what is built and the [overlaps](#overlaps-decided-once). The lead writes them after the session; the pack's author creates and edits no issues. Every contract item below is additive and ships with the code that uses it ([0029](../decisions/0029-additive-contracts-ship-with-consumers.md)); E17 needs no contract change now (the bot's clone already refuses a live source). Risk follows [P5](step-10-admin-operations/questions.md#p5-risk-classes). Each issue names the decisions it carries (its **Decisions** line); the [decision trace](#decision-trace) maps all 77.

Rules from step 7 for every issue with a page or a screen: organiser sheets keep the shell's type scale and screen views keep Screen's one type scale (#1030); a view that shows on a screen is checked at 1920×1080 and at 2560×1440; attendee and organiser pages at 390 px and 1280 px; CI screenshots sit next to the mockups.

### New · feat(admin): alerts and incidents (high)
- [ ] `contracts/admin.md` and `admin.openapi.yaml`: incidents (list, read, history), ack, mute and unmute, the alert settings group, and the `admin.alert.*` events (D3); `contracts/events.md` names admin as a second emitter of platform events
- [ ] The engine: the ported debounce and incident rules with canccumanager's `state` and `alerts` tests as the spec; reminders; mutes that end; deploy grace, keeps changing, one cause, one incident per zone (E4–E6, O8); incidents and timers in Postgres, one engine at a time by a Valkey lease on the bot's pattern (E15)
- [ ] The alert kinds of D1 from the built health checks and from the built events (`screen.device.offline` and `.online`, `bot.client.changed`) and the storage read (D9), with the words of L2 grown from Health's built "What to check"
- [ ] Rights `admin.health.read`, `admin.alerts.ack`, `admin.alerts.mute`, `admin.alerts.write` and the `on_duty` preset beside the built presets; roles holding `admin.settings.read` keep Health (U1); audited (O4); event incidents under RLS, platform incidents in an allow-listed global table (D7); retention (D8)
- [ ] Health: Now with "Needs you", History, Alert settings, at 1280 px and 390 px ([mockups 02, 03, 05](step-10-admin-operations/02-health-needs-you.svg)); the event's parts and one coarse platform word from the modules switched on (U2, D18)
- [ ] Stack health on the superadmin hostname, read-only, with platform incidents and room for step 14's rows ([mockup 06](step-10-admin-operations/06-stack-health.svg)); its pages wait for #52's superadmin sessions *Plan: they wait for the superadmin sign-in, step 10's first ticket (#1301), not #52.*

**Decisions:** U1, U2, U5, U6, U7, U9, U10, L1, L2, L3, L6, L8, L9, L10, D1, D2, D3, D7, D8, D9, D18, E3, E4, E5, E6, E9, E10, E12, E14, E15, E16, O1, O2, O4, O7, O8.
Out of scope: Discord delivery (the next issue); fixes and logs (the fixes issue); series and venues; anything for attendees (U9).

### New · feat(bot,admin): alerts in Discord, the webhook fallback and `/platform status` (high)
- [ ] The bot consumes `admin.alert.*` and posts one living message per incident in the `alerts` purpose's channel, edited in place, reminders as replies, the `alert_role` purpose's role mentioned on Down (U3, L4, D4; bot contract, additive: two purposes); the platform binding for platform alerts (O6)
- [ ] Acknowledge and Mute 1 h buttons on the bot's signed ids, acting through an acting token for module `admin` on admin's public ack and mute (D5, L5); an unknown user gets the built sign-in answer (E13)
- [ ] The webhook fallback per audience as a write-only secret on pizza's reader-key pattern, listed on the Integrations page, with a link button; `LANSTAGE_PLATFORM_ALERT_WEBHOOK` asked by `setup/install` (D6); not-delivered and retries (E1, E2); message caps (O3)
- [ ] `/platform status`: the event's view and the stack's, private answers (U16)
- [ ] Admin's `ci/stack-smoke.sh` of the exit criterion against the built `fake-discord` (O5, P3)

**Decisions:** P3, U3, U4, U16, L4, L5, D4, D5, D6, E1, E2, E13, O3, O5, O6.
No longer blocked: the bot module is built (#121). Out of scope: alert kinds and their rules (the first issue). `setup/install` makes it high on its own.

### New · feat(admin,deploy,kit): fixes: the ops sidecar, typed actions and auto-fix (high)
- [ ] The `ops` sidecar in `deploy/`: the only container with the Docker socket, through a proxy that allows only `restart`, `inspect` and `logs` of containers labelled `lanstage.part`; admin calls it on the internal network with its service identity (D10)
- [ ] Typed actions with their right, guard and audit entry: part Restart and Logs (superadmin), screen Identify and Reload (built commands), bot Reconnect (bot contract, additive), Retry of a copy part (D11)
- [ ] The three auto-fix rules on the ported engine with `autorestart.test.ts` as the spec; the guard reads live takeovers, emergencies, casts and tournament sessions on the screens in every event; "waited", "blocked" and "gave up" as timeline entries (E7, E8)
- [ ] Redaction in both kits with the legacy tests (D13); the Fixes page and the restart dialog ([mockups 06, 07](step-10-admin-operations/07-fixes.svg)); a part's last 200 lines (D12)

**Decisions:** D10, D11, D12, D13, E7, E8.
Out of scope: per-event log lines (D12 B, a `Roadmap note:`); host scripts in `setup/`.

### Moved in · #744 `/admin` by role: the control center, the crew desk and module desks (normal)
Kept as written ([overlaps](#overlaps-decided-once)), ordered after the alerts issue: its "needs you" list reads the incidents (L1), its "Platform" entry opens Stack health (L8).

### Moved in · #749 People with presence, check-in and one-tap roles (high)
Kept as written; its one-tap roles grant the crew presets, `on_duty` included (U1, U8). Last in the order; it still waits for the bot's per-person presence read.

**Decisions:** U8.

### New · feat(admin): the next event: series pages and copy from the last event (high)
- [ ] The superadmin's Series pages and "New event in this series" filled from the last event ([mockup 09](step-10-admin-operations/09-next-event.svg)); the source is a platform event only (scope rule)
- [ ] Copy parts declared by each module (D14); admin's copy job: parts, progress, retry, "already cloned" as done, the bot's `source_live` as "waits" (U12–U14, E11, E17); its endpoint in `contracts/admin.md`
- [ ] The copy endpoints that are missing, each with its module's contract: tenants (#150), agenda (contracted), screen (zones, layouts, playlists, schedules), theming (the published theme), moments and pizza (an endpoint beside today's `tenants.tenant.cloned`), notify (topic settings and custom topics); the bot's and the tournament's are built
- [ ] "Copy from the last event" with the draft's start card ([mockup 10](step-10-admin-operations/10-copy-from-last.svg)); a stack test copying the demo event

**Decisions:** P4, U11, U12, U13, U14, L7, D14, D17, E11, E17.
Blocked by #150 and #52. If P4 is A2 it goes to the Go-public track's order. If it passes about 10,000 changed lines, the package plan splits it at its links (the job and admin's pages; each module's copy part).

### New · feat(admin): venues and the venue profile (high)
- [ ] The superadmin's Venues pages on the built venues API: addresses with "you are here", house rules, Wi-Fi, floor plan, crew notes, the venue's screens from Screen's built registry, the events at it ([mockup 11](step-10-admin-operations/11-venues.svg))
- [ ] `crew_notes` in the venue profile and the event's venue info, crew only (tenants contract, additive, D15)

**Decisions:** U15, D15, D16.
Smaller than drawn: each event's venue info and its "copy again" are built (U15). Blocked by #52 (superadmin sessions); goes with the next event if P4 is A2. The planner may put the two in one package (one accept).

### Dropped and noted
- **The LAN reset (D16 of the signup site):** dropped (U17); no issue.
- **Importing legacy data:** dropped by the scope rule; a `Follow-up:` for the bot's legacy-files import of the manager's alert settings.
- **Pre-flight checks:** step 14's readiness ([overlaps](#overlaps-decided-once)); a `Roadmap note:` that they can reuse the alert kinds.
- **Per-event log lines, an on-duty switch, a public status line:** `Roadmap note:` candidates (D12, U18, U9).

### Decision trace
Every question id maps to the issue that carries it, so the gate can check each decision against its issue. Every id appears once.

| Issue | Decision ids |
|---|---|
| Alerts and incidents | U1, U2, U5, U6, U7, U9, U10, L1, L2, L3, L6, L8, L9, L10, D1, D2, D3, D7, D8, D9, D18, E3, E4, E5, E6, E9, E10, E12, E14, E15, E16, O1, O2, O4, O7, O8 |
| Alerts in Discord | P3, U3, U4, U16, L4, L5, D4, D5, D6, E1, E2, E13, O3, O5, O6 |
| Fixes | D10, D11, D12, D13, E7, E8 |
| #749 People | U8 |
| The next event | P4, U11, U12, U13, U14, L7, D14, D17, E11, E17 |
| Venues | U15, D15, D16 |
| Every issue (its risk line) | P5 |
| No issue: the step's direction, this issue set, the overlap table, a drop and a note | P1, P2, P6, U17, U18 |

### Order (a sketch for the planner)
1. **Alerts and incidents** first: its contract and events unblock the rest.
2. Then in parallel: **fixes** and **alerts in Discord** (the bot is built); **#744** after the alerts issue.
3. **#749** when the bot's presence read exists.
4. **The next event** and **venues** once #150 and #52 have merged, as one package or two in order, in this step or the Go-public track's (P4). *Plan: the Go-public track's (P4 A2).*

## The step 10 gate
*Plan: replaced by the [Plan's gate](#the-step-10-gate), which adds the alert window to slot 1 and moves slot 4 with the next event.*

The proposed exit criteria, run as test slots on the dev server and in CI, as step 7's gate was:
- **Slot 1, a part down (CI and dev):** admin's stack smoke stops a part; an incident opens; `fake-discord` gets one message; its Acknowledge button acks it as a member with `admin.alerts.ack`; no reminder follows; starting the part again edits the message to "back after N min". On the dev server the same with the event's real alert channel.
- **Slot 2, a dark screen (dev):** a paired demo screen is closed; `screen_dark` opens 2 min after `screen.device.offline`; a stuck one is reloaded by its rule and comes back whole, checked at 1920×1080 and at 2560×1440.
- **Slot 3, a restart during live work (dev):** the tournament's test-run command (#1041) holds the screens on a live phase: `docker compose -f deploy/compose.yml exec -T tournament node dist/test-run-cli.js start --scenario S4 --phase live --crew sim`. A manual restart of `screen` names the demo event and its Test Cup and needs the part's name typed; the auto-fix is blocked once, as a timeline entry. Then `cleanup` ends with `clean`.
- **Slot 4, the next event (stack test), only if P4 keeps it in step 10:** the demo event's next draft copied with every chosen part done, one part failed and retried, and the bot's part waiting while the source is live.
- canccumanager's ported tests pass (debounce, alerts, auto-restart, redaction).

## Open questions
Every open question found is in the [question bank](step-10-admin-operations/questions.md): 77 in six themes, each with options, a recommendation and a status line. The product owner decides only the eight in [Decide in the session](#decide-in-the-session); the rest are accepted as recommended unless the product owner objects.
