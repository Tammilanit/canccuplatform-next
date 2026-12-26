# Undo instead of "are you sure", and no browser dialogs on organiser pages: implementation plan

> **For agentic workers:** carry this plan out task by task with superpowers:executing-plans, test first. Steps use checkboxes (`- [ ]`) for tracking.

**Goal:** what is easy to bring back happens at once and can be undone for 10 seconds; a question on the page comes only before what can't be brought back; no organiser page opens `confirm`, `alert` or `prompt`.

**Architecture:** one browser script, `packages/ui/undo.js`, holds the undo bar and the in-page question. Admin serves it to every organiser shell, as it serves `shell.js`. For a removal that has no way back today, the script **keeps the request for 10 seconds**: the page shows the thing as gone, Undo drops the request, and the request goes out when the time is up. No database grace, no sweep, no restore endpoint: the same id stays by itself, nothing flickers, and nobody else is told anything until the request goes out. What already has a way back acts at once, and Undo calls that way back.

**Tech stack:** plain browser JS, TypeScript (vitest, Playwright Chromium browser tests), Python (pytest).

**Spec:** issue #1603; the step 14 plan, first part (`docs/briefs/step-14-hardening.md`, L9 A; drawings `undo-390.png` and `confirm-390.png`).

## The product owner's answers and the lead's decisions (2026-12-26)

- **Q1 A:** a quiet **Remove** with Undo on a run-of-show item's page and sheet, for mistakes; nobody is told. Cancel stays as it is.
- **Q2:** withdrawing an announcement that is out goes off at once, as today, with no Undo, and so does clearing a push. A **scheduled** announcement, not out yet, gets the 10-second Undo.
- **No grace in the database.** `undo.js` keeps the request for 10 seconds. It sends the request at once when the page is hidden or left (`fetch` with `keepalive`), and before any other change on the same page (a form submit, a Studio call, a new offer). If the browser dies inside the 10 seconds, the thing simply stays.
- **What has a way back today** (freeze and unfreeze, a statistics reset, ignoring a game) acts at once, and Undo calls that way back.
- **Two people at once:** the request carries the revision where the place has one, and the place's usual conflict answer is shown in the bar.
- **Q3:** as the table says, except that **switching a module off keeps its question** (visitors and screens notice it at once).
- **Q4 A:** `beforeunload` stays for closing the tab in the two Studio editors only; in-page links and buttons ask on the page.
- **Stories:** Remove step, Remove trigger and Reset use the same 10-second wait. No undo table.
- Expected size: well under 2,000 lines.

## Sorting: every "are you sure" step of the organiser pages

**Wait** = the request is kept for 10 seconds, with Undo. **Way back** = done at once; Undo calls the way back that exists. **Question** = asked on the page first. **Kept** = already an in-page question that says what follows; only sorted here.

| Page | Step | Today | Sorted |
| --- | --- | --- | --- |
| Agenda, item page and sheet | Remove (new, Q1) | — | Wait |
| Agenda | Cancel… | own page, preview of who is told | Kept |
| Agenda | Delay / show now | preview sheet, 2-minute undo after | Kept |
| Moments, Announcements | Withdraw a scheduled one | one tap | Wait |
| Moments, Announcements | Withdraw one that is out | one tap | at once, as today (Q2) |
| Moments, story builder | Remove step, Remove this trigger | saves at once | Wait |
| Moments, stories | Reset to default, Reset all | saves at once | Wait |
| Screen, playlist editor | Remove an item (✕) | page only, until Save | Undo on the page |
| Screen, zone editor | Remove a widget | page only, until Save | Undo on the page |
| Screen, zone editor | Reset boxes (`studio-layout.js`) | `confirm()` | Undo on the page |
| Screen, zone editor | Leave with unsaved changes (`studio-zone.js`) | `confirm()` | Question |
| Screen, zone editor | Hold a living shape (`studio-zone.js`) | `confirm()` | Question |
| Screen, Content | Clear a push | two-tap | at once, no Undo (Q2) |
| Screen, Pins | Freeze, unfreeze | two-tap | Way back (`PUT /api/screen/pin` with what it restores) |
| Screen, Schedule | Delete a window | two-tap in the dialog | Wait (with `?revision=`) |
| Screen, Content | Delete a playlist | two-tap | Question (its items and windows go with it) |
| Screen, Zones | Delete a zone | two-tap | Question (its layout and schedule go) |
| Screen, Content | Delete an asset | two-tap | Question (its files are deleted) |
| Screen, Devices | Revoke a device | two-tap | Question (it must pair again) |
| Screen, Devices | Clear pairing codes | two-tap | Question (screens waiting must ask again) |
| Bot, Overview | Unbind the server | `confirm()` | Question (purposes and posts are deleted) |
| Bot, Setup | Switch to the platform bot | `confirm()` | Question (own credentials are erased) |
| Bot, Statistics | Reset | `confirm()` | Way back (`DELETE /api/bot/stats/since`) |
| Games, crew | Ignore a game | own ask page | Way back (un-ignore) |
| Games, crew | Merge | ask card | Kept (says it can't be undone) |
| Admin, Event | Switch a module off | ask card | Kept (lead's decision 4) |
| Admin, People | Remove a person | own page | Kept |
| Admin, Stack | Restart a part | sheet, typed name while live | Kept |
| Admin, Profile | Load or replace | ask card | Kept |
| Theming, Studio | Delete my look, discard draft, reset to preset, replace with a look, the Light-look warning | `<dialog>` on the page | Kept |
| Theming, Studio | Back to simple mode, remove own CSS | disclosure, then a danger button | Kept |
| Pizza, holder | Cancel an order | own page | Kept |
| Tournament, setup | Remove the session | disclosure | Kept |
| Notify, Topics | Remove a custom topic | own page | Kept |

Steps that delete at once with no question today (tournament footage, a cue, a library sound, the templates, the alerts webhook, pizza's stale-order cancel, reader keys) have no "are you sure" step to sort; they become `Follow-up:` lines in the PR.

## Global constraints

- The bar's time is **10 seconds**. It stops while the bar has keyboard focus or the pointer is on it, and starts again when both leave.
- The bar's words: what happened (`"Quiz night" removed`), then the button `Undo · <n> s`. After an undo: "Undone." A request refused when it goes out: "Couldn't do that: <the place's message>", and the thing shows again.
- The question's parts, in order (`confirm-390.png`): a title, what follows, the loss in the danger colour ending "This can't be undone.", then the danger button that says what it does, then the keep button. Focus starts on the keep button; Escape keeps.
- Names: CSS `lanstage-undo`, `lanstage-ask`; the global `window.lanstageUndo`; markup attributes `data-lanstage-ask` (with `data-ask-title`, `-follows`, `-loss`, `-act`, `-keep`) and `data-lanstage-undo` (with `data-undo-text`, `data-undo-hide`).
- No contract endpoint, migration or event is added or changed except agenda's quiet removal from its pages, which uses the existing hard removal.
- Organiser pages stay English (D14).

---

### Task 1: the shared script, its look and its markup helpers

**Files:** create `packages/ui/undo.js`, `packages/ui/src/undo.ts`, `packages/kit-py/src/lanstage_kit/ui_undo.py`; modify `packages/ui/ui.css`, `packages/ui/src/index.ts`, `packages/ui/package.json`, `packages/ui/src/shell.ts` and `packages/kit-py/src/lanstage_kit/ui.py` (the shell loads `/admin/static/undo.js`), `packages/ui/README.md`, `modules/admin/Dockerfile`, `modules/admin/src/lanstage_admin/pages.py` and `app.py` (`/static/undo.js`). Tests: `packages/ui/test/undo.browser.test.ts`, `packages/ui/test/undo.test.ts`, `packages/kit-py/tests/test_ui_undo.py`, a served-script test in admin.

**Produces:**
- Browser: `lanstageUndo.offer({ text, send?, back?, undo?, hide?, done? })`. `send` (`{ url, method, body, headers }`) is the request kept for 10 seconds; `back` is a way back called on Undo; `undo` is a local function; `hide` is the elements hidden while the request waits and shown again on Undo or on a refusal. `lanstageUndo.flush(): Promise<void>` sends a waiting request now. `lanstageUndo.ask({ title, follows, loss, act, keep, near? }): Promise<boolean>`. On load it wires `form[data-lanstage-ask]` and `button[data-lanstage-ask]` (ask first) and `form[data-lanstage-undo]` and its submit buttons (keep the form's request, hide `data-undo-hide`, the closest match).
- TypeScript: `askAttrs(a: Ask): Record<string, string>`, `undoAttrs(text: string, hide?: string): Record<string, string>`. Python: `ask_attrs(title, follows, loss, act, keep) -> str`, `undo_attrs(text, hide=None) -> str`, with the same output (a shared cases file read by both tests).

- [ ] Failing browser test: the bar (role `status`, text, `Undo · 10 s`); after 10 s the request goes out once; Undo drops it and shows the hidden thing; focus and hover stop the count; `pagehide` sends it at once with `keepalive`; a submit of another form sends it first; a refusal shows "Couldn't do that: …" and the thing again; `back` is called on Undo; `ask` draws its parts in order with focus on keep, and Enter on keep, Escape and the act button resolve as said; the bar and the question pass `contrastProblems` in Dark, Light and High contrast.
- [ ] Make it pass; failing and then passing markup tests for both kits; admin serves the script; commit.

### Task 2: the test that fails on a browser dialog

**Files:** `packages/ui/test/no-browser-dialogs.test.ts` and `no-browser-dialogs.ts`. It scans every organiser script (`modules/*/static/**/*.js`, `modules/*/src/**/static/**/*.js`), fails on a call to `confirm`, `alert` or `prompt` (bare or on `window`, `globalThis`, `self`), names the file and line, and allows `beforeunload` only in the two Studio editors. A self-test proves that each form is caught. It is red until Tasks 3 and 4 land.

### Task 3: Bot

`discord.js` loses `confirm`; `page_web.py`'s confirm option writes `ask_attrs`; Unbind and Use the platform bot ask on the page; Statistics' Reset acts at once and offers the way back. Tests: the forms' attributes, the reset's undo (done, undone, time passed, two people).

### Task 4: Screen Studio

`studio.js`'s two-tap `confirmed` and `studio-schedule.js`'s copy go. Zone, playlist and asset deletes, revoke and clear codes ask on the page. Clear a push acts at once. Pins act at once with Undo calling `PUT /api/screen/pin` with what the answer restores. A schedule window's delete waits 10 seconds with its revision. The playlist editor's ✕, the zone editor's widget remove and Reset boxes undo on the page (the same item back at its place). Leaving with unsaved changes and the hold question ask on the page.

### Task 5: Agenda, a quiet Remove

A form `POST /items/{id}/remove` with the item's revision on the item's page and sheet (`data-lanstage-undo`, hiding the item's row or card). The handler removes as `DELETE /api/agenda/items/{id}` does (its `agenda.item.removed`; no announcement, no undo table), refuses a stale revision with the usual conflict, and an item managed by a session as Cancel does. `contracts/agenda.md` names the page's Remove. Tests: done, refused stale (two people), managed refused; the browser side (undone, time passed) is Task 1's.

### Task 6: Moments, a scheduled withdraw and the stories

The Withdraw form of a scheduled announcement carries `data-lanstage-undo`; one that is out does not. Remove step, Remove this trigger, Reset to default and Reset all carry it on their submit buttons. Tests: each markup, and that a stale stories revision still gets its conflict.

### Task 7: Games, ignore with a way back

Ignore acts at once from the crew list (no ask page step), with Undo calling un-ignore. Tests: done, undone, two people.

### Task 8: shots and the PR body

Shots at 390 and 1280 px of the bar (agenda Remove) and the question (Delete a zone), beside `undo-390.png` and `confirm-390.png`. The PR body: the table as built, the dialogs replaced, what a screen shows in the 10 seconds (nothing changes until the request goes out; an undone removal never reaches a screen), the follow-ups.
