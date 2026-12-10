# Step 8 · Admin operations: decisions

> The record of the product owner's answers to the refreshed step 8 pack ([#1070](https://github.com/Tammilanit/canccuplatform-next/issues/1070), PR [#1077](https://github.com/Tammilanit/canccuplatform-next/pull/1077)), given on the Admin Operations Decisions page on 2026-12-10. The [Plan](../step-8-admin-operations.md#plan) turns it into the step's design and issue set. Question ids point into [questions.md](questions.md).

## The eight "Decide in the session" questions
All eight as recommended, in the pack's order:

| # | Question | Answer | What it means |
|---|---|---|---|
| 1 | [P1](questions.md#p1-the-direction) The direction | **C** | The calm crew desk |
| 2 | [P4](questions.md#p4-series-and-clone-overlap-with-the-go-public-track) Does step 8 wait for #150 and #52? | **A2** | Step 8 closes on alerts, Discord, fixes and the crew desk; the next event and venues go to the Go-public track's order, after #150 and #52 |
| 3 | [D10](questions.md#d10-the-executor) The executor | **B** | The fenced `ops` sidecar: the only container with the Docker socket, through a proxy that allows `restart`, `inspect` and `logs` of `canccu.part` containers |
| 4 | [U13](questions.md#u13-who-runs-a-clone) Who runs a copy | **B** | A server job in admin: progress per part, safe to close the tab, retry of a failed part |
| 5 | [D1](questions.md#d1-the-alert-kinds) The alert kinds | **A** | The fixed catalog of eight: `part_down`, `part_slow`, `screen_dark`, `screen_stuck`, `bot_offline`, `storage_nearly_full`, `fix_gave_up`, `fix_blocked`; delivered inside the alert window below |
| 6 | [U2](questions.md#u2-what-event-crew-see-of-the-platform) What event crew see of the platform | **B** | The event's own facts and one coarse platform word (ok, slow, down) |
| 7 | [U3](questions.md#u3-who-hears-an-alert-in-discord) Who hears an alert in Discord | **B** | The event's alert channel, and one role mentioned on Down; with the product owner's note below |
| 8 | [E8](questions.md#e8-a-restart-while-an-event-is-live) A restart while an event is live | **A** | A manual restart warns with each live event and what runs there and asks for the part's typed name; automatic ones are blocked and say so once |

## The other 69
No objection: **P2, P3, P5, P6, U1, U4, U5, U6, U7, U8, U9, U10, U11, U12, U14, U15, U16, U17, U18, L1–L10, D2–D9, D11–D18, E1–E7, E9–E17, O1–O8 as recommended**, each with its status line in the question bank (Built or Recommended, with the reason given there). Where the alert window below changes how a recommendation is delivered (E9, E10, D1), the window wins.

## The product owner's note on U3
On U3 the product owner added: alerts not 365 days a year, only during the events, or during development phases if needed.

## The alert window
The lead's reading of the note on U3, accepted with the [Plan](../step-8-admin-operations.md#the-alert-window). It changes E9 (now every crew-facing kind, not only `screen_dark`), E10 (draft and archived events are outside the window by the same rule) and the delivery of D1's kinds:
- **An event's alerts** (every crew-facing kind) are sent only while that event is live and outside its quiet hours (the agenda's `quiet_hours`).
- **Platform alerts** are sent only while any event on the platform is live, or while the superadmin's **"Alerts on until …"** switch is set. The switch is for development phases: it ends by itself, at most 14 days ahead, and setting or clearing it is audited.
- **Outside the window nothing pings.** Incidents still open, close and show on Health, History and Stack health, and the crew sees them when they look. When the window opens with an incident still open, one message is sent for it, not one per missed reminder.

Mockups: [plan-alert-settings.svg](plan-alert-settings.svg) and [plan-stack-health.svg](plan-stack-health.svg).
