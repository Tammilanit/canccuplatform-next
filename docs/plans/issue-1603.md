# Undo instead of "are you sure", and no browser dialogs on organiser pages: implementation plan

> **For agentic workers:** carry this plan out task by task with superpowers:executing-plans, in one session per run, test first. Steps use checkboxes (`- [ ]`) for tracking.

**Goal:** what is easy to bring back happens at once and can be undone for 10 seconds; a question on the page comes only before what can't be brought back; no organiser page opens `confirm`, `alert` or `prompt`.

**Architecture:** one undo bar and one in-page question, each built once: the markup in `packages/ui` (TypeScript) and `lanstage_kit` (Python), the look in `ui.css`, and the behaviour in one browser script, `packages/ui/undo.js`. Admin serves that script to every organiser shell, as it already serves `shell.js`. Each place that offers an undo keeps its own small server side: a removal waits out a short grace before it reaches screens and other modules, and an undo inside the grace cancels it, so the same row (the same id) simply stays.

**Tech stack:** TypeScript (Fastify, vitest, Playwright Chromium browser tests), Python (Starlette, pytest), Postgres migrations per module, plain browser JS.

**Spec:** issue #1603; the step 14 plan, first part (`docs/briefs/step-14-hardening.md`, L9 A; drawings `undo-390.png` and `confirm-390.png`).

## Checked against main (the pack is from November)

The issue names four places that must get an undo. On main (5c65ec26) two of them are not what the issue describes, which is why this plan comes first.

| The issue says | What main has |
| --- | --- |
| Removing a run-of-show item | No organiser page removes an item. `DELETE /api/agenda/items/{id}` exists (hard delete, `edits.py:228`), but only the dev seed calls it. The pages offer **Cancel…**, a page of its own that previews who is told (`edit_pages.py:41`). Cancel is soft (`status: cancelled`), its 2-minute undo makes a **new** item (`undo.py`, `add_again`), and the contract says "Cancelling is final" (`contracts/agenda.md:91`). |
| Taking an announcement off | Moments' **Withdraw** (`announce/list-views.ts:47`): one tap, soft (`status: withdrawn`), no way back. |
| Removing a story | There is **no per-story delete**. Builder steps and triggers come off with "Remove step" and "Remove this trigger" (`story/builder-steps.ts:216`, `builder-overview.ts:152`), which save the whole stories document at once. "Reset to default" and "Reset all" overwrite the event's copy (`story/routes.ts:263`). None of them asks or offers an undo. |
| A zone's playlist item | The ✕ in the playlist editor (`static/studio-playlist-editor.js:173`) changes only the page; the playlist is saved on **Save**. The zone editor's widget remove (`static/studio-zone.js:67`) works the same way, and saving a zone already has a 10-minute undo. |

## Questions for the product owner

The plan goes ahead with each recommendation unless the product owner picks another option when accepting it.

- **Q1. What does "removing a run-of-show item" mean?**
  - **A.** A new **Remove** on the item's page and sheet: the item goes at once, with Undo; it is gone for everyone after the grace. **Cancel…** stays as it is: it previews who is told, and what was told can't be taken back.
  - **B.** Cancel itself becomes the undoable action: no preview page, and its undo brings back the same item. That changes "Cancelling is final" in the contract.
  - **Recommendation: A.** It matches the drawing ("Quiz night" removed, Undo), and Cancel's preview page is the question before something that can't be undone (people are told). Cancel's own 2-minute undo is left alone.
- **Q2. What do screens show during the 10 seconds?** (Acceptance criterion: no flicker through a removed and restored item.)
  - **A. Grace:** the removal reaches screens, Discord, push and the other modules only when the undo is over. Until then they show the thing as it was; the organiser pages already show it gone. The bar keeps the grace open while it is paused (focus or pointer on it), up to 2 minutes from the action. An undo then sends nothing to anyone.
  - **B. At once:** the removal goes everywhere at once, and Undo puts the same row back. Screens drop the item and draw it again.
  - **Recommendation: A**, the only option that meets the criterion. The cost: a withdrawn announcement or a removed playlist entry stays on screens up to 10 seconds longer, and the undo bar says so ("Off the screens in 10 s").
- **Q3. Which "are you sure" steps change?** The table under Sorting changes only the steps where the sort changes what happens: a browser dialog or a two-tap button becomes an in-page question, and a question in front of something reversible becomes an undo. Questions that are already on the page and say what follows (theming's dialogs, admin's Remove person, the restart sheet and others) are sorted but keep their form; the admin pass after this issue (step 14 plan, first part) gives them the shared look.
  - **Recommendation: as the table says.**
- **Q4. Closing the tab with unsaved changes.** The playlist and zone editors use `beforeunload`, which shows the browser's own box. No page can draw its own box when the tab closes.
  - **A.** Keep `beforeunload` for closing the tab only; every in-page link and button asks with the in-page question instead.
  - **B.** Drop it and lose the unsaved changes.
  - **Recommendation: A.** The test fails on `confirm`, `alert` and `prompt`, and allows `beforeunload` in these two editors only, each with its reason.

## Sorting: every "are you sure" step of the organiser pages

**Undo** = done at once, with the 10-second bar. **Question** = the in-page question first. **Kept** = already an in-page question that says what follows; only sorted here.

| Page | Step | Today | Sorted | How it comes back |
| --- | --- | --- | --- | --- |
| Agenda, item page and sheet | Remove (new, Q1) | — | Undo | grace on `agenda_items` |
| Agenda | Cancel… | own page, preview | Kept | (people are told) |
| Agenda | Delay / show now | preview sheet | Kept | 2-minute undo stays |
| Moments, Announcements | Withdraw | one tap | Undo | grace on `moments_announcements` |
| Moments, story builder | Remove step, remove trigger | saves at once | Undo | the previous document, revision-checked |
| Moments, stories | Reset to default, Reset all | saves at once | Undo | the previous document, revision-checked |
| Screen, playlist editor | Remove an item (✕) | page only, until Save | Undo | on the page (the same item object, its id and place) |
| Screen, zone editor | Remove a widget | page only, until Save | Undo | on the page |
| Screen, zone editor | Reset boxes (`studio-layout.js:116`) | `confirm()` | Undo | on the page (until Save) |
| Screen, zone editor | Leave with unsaved changes (`studio-zone.js:326`, `:334`) | `confirm()` | Question | — |
| Screen, zone editor | Hold a living shape (`studio-zone.js:385`) | `confirm()` | Question | — (a choice, not a loss) |
| Screen, Content | Clear a push | two-tap | Undo | grace on the push (Q2) |
| Screen, Pins | Freeze, unfreeze | two-tap | Undo | `PUT /api/screen/pin` with the `restores` it answers |
| Screen, Schedule | Delete a window | two-tap in the dialog | Undo | grace on `screen_schedules` |
| Screen, Content | Delete a playlist | two-tap | Question | (items and windows go with it) |
| Screen, Zones | Delete a zone | two-tap | Question | (its screens show the welcome page; layout and schedule go) |
| Screen, Content | Delete an asset | two-tap | Question | (its files are deleted) |
| Screen, Devices | Revoke a device | two-tap | Question | (it must pair again) |
| Screen, Devices | Clear pairing codes | two-tap | Question | (screens waiting must ask again) |
| Bot, Overview | Unbind the server (`discord.js:96`) | `confirm()` | Question | (purposes and posts are deleted) |
| Bot, Setup | Switch to the platform bot | `confirm()` | Question | (own credentials are erased) |
| Bot, Statistics | Reset | `confirm()` | Undo | `DELETE /api/bot/stats/since` (exists) |
| Games, crew | Ignore a game | own ask page | Undo | `DELETE /api/games/catalogue/{id}/ignored` (exists) |
| Games, crew | Merge | ask card | Kept | (says it can't be undone) |
| Admin, Event | Switch a module off | ask card | Undo | switch it on again (exists) |
| Admin, People | Remove a person | own page | Kept | (roles and sessions are deleted) |
| Admin, Stack | Restart a part | sheet, typed name while live | Kept | — |
| Admin, Profile | Load or replace | ask card | Kept | (a copy is saved first) |
| Theming, Studio | Delete my look, discard draft, reset to preset, replace with a look, the Light-look warning | `<dialog>` on the page | Kept | — |
| Theming, Studio | Back to simple mode, remove own CSS | disclosure, then a danger button | Kept | — |
| Pizza, holder | Cancel an order | own page | Kept | (the holder is told) |
| Tournament, setup | Remove the session | disclosure | Kept | — |
| Notify, Topics | Remove a custom topic | own page | Kept | (its subscriptions go) |

Steps that delete at once with no question today (tournament footage, a cue, a library sound, announcement templates, agenda templates, the alerts webhook, pizza's stale-order cancel, reader keys) have no "are you sure" step to sort. They become `Follow-up:` lines in the PR, so this issue does not grow.

## Global constraints

- The bar's time is **10 seconds**. It stops while the bar has keyboard focus or the pointer is on it, and starts again when both leave.
- The bar's words: `"<name>" removed` (or what happened), then `Undo · <n> s`. After a late undo: "Too late to undo: <name> is gone." After an undo the stale state refuses: "<who> changed it since: nothing was undone."
- The question's parts, in order (`confirm-390.png`): a title ("Delete the café?"), what follows, the loss in the danger colour ending "This can't be undone.", then two buttons that say what they do: the danger one first ("Delete the café"), then the keep one ("Keep it"). Focus starts on the keep button; Escape keeps.
- The grace is 10 s from the action, held open while the bar is paused, **at most 2 minutes** from the action (Q2 A).
- Undo is offered to anyone holding the right that made the change, not only its author: two people may work the same list.
- Names: CSS `lanstage-undo`, `lanstage-ask`; JS global `window.lanstageUndo`; error codes `undo_too_late` (409) and the module's existing stale code (`undo_stale` in agenda, `version_conflict` in screen and moments).
- Contracts: only additive changes (an optional `undoable` on a removal, a `restore` and a `hold` endpoint per place, the new error code). No breaking change, no destructive migration: the grace columns are new, nullable columns.
- Organiser pages stay English (D14).

## Review focus

1. **The tab closes inside the grace.** The removal must still happen, through the module's sweep at the end of the grace, not wait for a page. Tested per place with no client: the sweep removes it and sends the events.
2. **The same thing is removed twice** (two tabs, or a double tap). The second removal is a no-op that answers the same undo; it never extends the grace twice or sends two events.
3. **An edit lands inside the grace.** Another person's stale form saves an item that is being removed: refused 409 with the shared words, never resurrecting it halfway. Covered by the "two people" test of each place.
4. **The bar on a page that reloads** (agenda's and games' form posts redirect). The bar is drawn by the server from the redirect's `undo=` and counts from the action's time (`data-until`), not from the page load; a reload after the grace draws no bar.
5. **A keyboard-only person.** Tab reaches Undo; focus on it pauses; the result is said through the bar's `role="status"`. A focused bar that disappears moves focus to the page's main heading, never to `<body>`.

---

### Task 1: the shared undo bar and in-page question

**Files:**
- Create: `packages/ui/undo.js` (plain browser script, no build step), `packages/ui/src/undo.ts`, `packages/kit-py/src/lanstage_kit/ui_undo.py`
- Modify: `packages/ui/ui.css` (the `lanstage-undo` and `lanstage-ask` rules, in `lanstage-base`, using the looks' tokens), `packages/ui/src/index.ts`, `packages/ui/package.json` (`files` and `exports` gain `undo.js`), `packages/ui/src/shell.ts:243` and `packages/kit-py/src/lanstage_kit/ui.py:78` (the shell loads `/admin/static/undo.js` beside `shell.js`), `packages/ui/README.md`, `modules/admin/Dockerfile` (copy `packages/ui/undo.js`, `LANSTAGE_UI_UNDO_JS`), `modules/admin/src/lanstage_admin/pages.py` and `app.py` (`/static/undo.js`, as `/static/ui.css`)
- Test: `packages/ui/test/undo.browser.test.ts`, `packages/ui/test/undo.test.ts`, `packages/kit-py/tests/test_ui_undo.py`, `modules/admin/tests/test_sign_in_states.py` (the script is served)

**Interfaces:**
- Produces, TypeScript: `askPanel(o: { title: string; follows: string; loss: string; act: string; keep: string; form?: { method: string; action: string } ; id?: string }): Html` and `undoBar(o: { text: string; action: string; until: string /* ISO */; method?: "POST" }): Html`.
- Produces, Python (`lanstage_kit.ui_undo`): `ask_panel(title: str, follows: str, loss: str, act: str, keep: str, *, action: str | None = None, panel_id: str | None = None) -> str` and `undo_bar(text: str, action: str, until: datetime) -> str`, with the same markup as the TypeScript (a shared cases file `packages/ui/test/undo-cases.json`, read by both tests, as `hub-bar-cases.json` is).
- Produces, browser: `window.lanstageUndo.offer({ text, until?, url?, method?, body?, hold?, undo? }): void`, where `url` (+`method`, `body`) is the server undo and `hold` the URL pinged every 5 s while paused, and `undo` is a local function for page-only undos. `window.lanstageUndo.ask(o: { title, follows, loss, act, keep, near?: Element }): Promise<boolean>` draws the question after `near` (or at the top of `main`) and resolves `true` on the act button, `false` on keep or Escape. On load the script also wires every server-drawn `.lanstage-undo[data-until]` and every `form[data-lanstage-ask]` (whose submit first asks, with the panel built from its `data-ask-*` attributes).

- [ ] **Step 1: failing browser test** `undo.browser.test.ts` loads a page with `ui.css` and `undo.js` in Chromium:
  - `offer` draws one bar with `role="status"`, text `"Quiz night" removed`, and a button named `Undo · 10 s`; after 10 s of fake time the bar is gone, and the local `undo` was never called.
  - Clicking Undo calls `undo` once, and the bar says "Undone."
  - Focus on the button at 3 s, then 30 s of fake time: the bar is still there and says `9 s`… `7 s` only after blur.
  - Hover: the same as focus.
  - A server undo answering 409 `undo_too_late`: the bar says `Too late to undo: Quiz night is gone.`
  - `ask(...)` draws the panel with the parts in the order of the constraints, focus on "Keep it"; Enter on it resolves `false`; the danger button resolves `true`; Escape resolves `false`, and the panel is removed each time.
  - The bar and the panel pass `contrastProblems` in Dark, Light and High contrast (`test/contrast.ts`).
- [ ] **Step 2:** run `npx vitest run test/undo.browser.test.ts` in `packages/ui`; expect FAIL (no `undo.js`).
- [ ] **Step 3:** write `undo.js`, the CSS and the markup helpers. One bar at a time: a new offer ends the old one (its removal stands). The bar sits above the phone's bottom bar and at the foot of the content on a PC, as in `undo-390.png`.
- [ ] **Step 4:** failing markup tests `undo.test.ts` and `test_ui_undo.py` over `undo-cases.json` (escaping included: a name with `<` and `"`), then make them pass.
- [ ] **Step 5:** admin serves `/admin/static/undo.js`; the shell's markup loads it (update `shell.test.ts`, `test_ui.py` snapshots).
- [ ] **Step 6:** `scripts/check-module packages/ui`, `scripts/check-module packages/kit-py`, `scripts/check-module admin`; commit `feat(ui): one undo bar and one in-page question for organiser pages`.

### Task 2: the test that fails on a browser dialog

**Files:**
- Create: `packages/ui/test/no-browser-dialogs.test.ts`, `packages/ui/test/no-browser-dialogs.ts` (the scan, as `grid-rule.ts` scans), `scripts/browser-dialog-exemptions.txt` (the two `beforeunload` editors of Q4, each with its reason)

- [ ] **Step 1:** the test lists every organiser script: `modules/*/static/**/*.js`, `modules/*/src/**/static/**/*.js`, and inline `<script>` bodies in `modules/*/src/**/*.{ts,py}`, without `node_modules`, `dist` or tests. It fails on any `confirm(`, `alert(` or `prompt(` call (bare, `window.`, `globalThis.`, or `self.`), naming file and line. A method named `prompt` on another object (Notify's `installPrompt.prompt()`) is not a call to the global. It fails on `beforeunload` outside the exemptions. A self-test feeds it a stand-in file with each form and checks that each one is caught.
- [ ] **Step 2:** run it; expect FAIL naming `discord.js:96`, `studio-layout.js:116`, `studio-zone.js:326`, `:334` and `:385`.
- [ ] **Step 3:** commit the test with Task 3's and Task 4's fixes (the test goes green in Task 4). Push the red test first only on the branch, as the tests-first commit.

### Task 3: Bot, three browser dialogs

**Files:** `modules/bot/src/lanstage_bot/static/discord.js:90-100`, `modules/bot/src/lanstage_bot/page_web.py:162` (`data-bot-confirm` becomes the shared `data-lanstage-ask` and its `data-ask-*` parts), `page_overview.py:308`, `page_setup.py:118`, `page_stats.py:31`; test `modules/bot/tests/test_pages_ask.py` and the `discord.js` node test beside the others.

- [ ] **Step 1:** failing tests. Unbind and switch-to-platform forms carry `data-lanstage-ask` with their title, what follows and the loss ("Unbind the server?", "The bot leaves the server and stops answering.", "Its purposes and posts are deleted. This can't be undone.", "Unbind the server", "Keep it"; and for the switch, "Use the platform bot?", "Your own bot stops serving the server.", "Your bot's credentials are erased. This can't be undone.", "Use the platform bot", "Keep my bot"). Statistics' Reset has no ask attribute, and the page after it draws `undo_bar("Statistics reset", "<the undo form>", until)`, whose undo calls `DELETE /api/bot/stats/since`.
- [ ] **Step 2:** implement; `discord.js` no longer calls `confirm`.
- [ ] **Step 3:** tests per place: done (reset), undone (since back), time passed (no bar after `until`), two people (a second reset after the first's undo).
- [ ] **Step 4:** `scripts/check-module bot`; commit `fix(bot): in-page questions instead of the browser's, and undo for a statistics reset`.

### Task 4: Screen Studio, dialogs, two-taps and page-only undos

**Files:** `modules/screen/static/studio.js:66-100` (`confirmed` goes; a `data-call` button with `data-ask-*` asks through `lanstageUndo.ask`, one with `data-undo-*` offers an undo), `studio-layout.js:116`, `studio-zone.js:67`, `:326`, `:334`, `:385`, `studio-playlist-editor.js:173`, `:367-383`, `studio-schedule.js:160-178`, `src/studio/zone-views.ts:272`, `content-view.ts:178-186`, `devices-view.ts:163`, `:216`, `pins-view.ts:90`, `playlists-view.ts:165`, `schedule-editor.ts:199`, the Studio words (`t(...)` keys: each `*_confirm` key becomes an ask's parts); `contracts/screen.md` only for the push and the schedule window (Task 6). Tests: the existing `studio-actions.test.ts`, `studio-pins.test.ts`, `studio-schedule-editor.test.ts`, plus `test/studio-undo.browser.test.ts`.

- [ ] **Step 1:** failing tests:
  - Delete a zone asks "Delete <zone>?", "Its screens show the welcome page until you give them a new place.", "Its layout and schedule are deleted. This can't be undone.", "Delete <zone>", "Keep it". Keep sends nothing; the act button sends the `DELETE`.
  - The same for a playlist, an asset, a revoked device and cleared codes, with words from the table's last column.
  - The playlist editor's ✕ removes the item and offers Undo; Undo puts the same item object back at its index, and Save then sends a playlist equal to the one before.
  - The same for the zone editor's widget remove and Reset boxes.
  - Leaving the zone editor through a link with unsaved changes asks ("Leave without saving?", "Your changes to <zone> are not saved.", "They are lost. This can't be undone.", "Leave without saving", "Stay"); the hold question asks with its own words.
  - Pins: Freeze acts at once and offers Undo, which sends the `restores` answer back.
- [ ] **Step 2:** implement. `studio.js`'s two-tap `confirmed` and `studio-schedule.js`'s copy of it go.
- [ ] **Step 3:** Task 2's test passes; `scripts/check-module screen` (DB-less unit run, then the touched DB files by name, as screen's README says); the touched browser tests; commit `feat(screen): Studio asks on the page and undoes what comes back`.

### Task 5: Agenda, Remove with undo (Q1 A, Q2 A)

**Files:** migration `modules/agenda/migrations/NNNN_items_removing.sql` (`agenda_items.removing_until timestamptz NULL`, `removing_by text NULL`); `store.py` (organiser reads skip rows with `removing_until`; public reads, the timers and the events do not); `edits.py` (`DELETE /api/agenda/items/{id}?undoable=true` marks the row, answers 202 `{ "undo": { "url", "hold", "until" } }`; `POST /api/agenda/items/{id}/restore`, `POST …/hold`); a sweep in the module's existing tick that does the real removal (`edits.remove`, its events) at `removing_until`; `day_view.py:345` and `pages.py:244` (a Remove action for an item not managed by a session); `contracts/agenda.md` (Removing with undo, additive); tests `modules/agenda/tests/test_remove_undo.py`.

- [ ] **Step 1:** failing tests:
  - **Done:** Remove answers 202; the day view no longer lists the item; the public read and `agenda.item.removed` are unchanged until the sweep.
  - **Undone:** restore within 10 s clears the mark; the item has the same `id` and `revision`; the outbox holds no event.
  - **Time passed:** with the clock past `until`, the sweep removes the row and sends `agenda.item.removed` once; restore answers 409 `undo_too_late`.
  - **Hold:** `hold` at 8 s moves `until` to now + 10 s, never past the action + 120 s.
  - **Two people:** B edits the item during A's grace: 409 `item_removing`, "<A> removed it: it goes in N s"; A's undo still works. B removing it again answers A's same undo, with no second mark.
  - **The tab closes:** no client, only the sweep: removed, events sent.
- [ ] **Step 2:** implement. The page posts through the same write; the redirect carries `undo=<item id>`, and the day view draws `undo_bar('"<title>" removed', …, until)`.
- [ ] **Step 3:** `scripts/check-module agenda`; migration lint; commit `feat(agenda): remove a run-of-show item with undo`.

### Task 6: Moments and Screen, taken off screens with undo (Q2 A)

**Files:** Moments: migration (`moments_announcements.withdrawing_until`, `withdrawing_by`), `announce/service.ts:321-330` (`withdraw(id, { undoable })` marks; the tick's sweep ends its moments and emits `moments.announcement.withdrawn` at `until`; `restore`, `hold`), `announce/routes.ts:304`, `announce/pages.ts:340`, `announce/list-views.ts:47`, `contracts/moments.md` (Sending, scheduling, editing, withdrawing: additive). Screen: migration (`screen_pushes.clearing_until`, `screen_schedules.removing_until`), `content/push.ts:130`, `content/schedules.ts:193`, the scheduler's and the tick's reads, `contracts/screen.md` (additive). Tests: `modules/moments/test/announce-undo.test.ts`, `modules/screen/test/push-undo.test.ts`, `modules/screen/test/schedule-undo.test.ts`.

- [ ] **Step 1:** failing tests for each of the three, with the same five cases as Task 5 (done, undone, time passed, hold, two people) and the closed tab. For the announcement, "undone" also means its moments never ended: the screen's composed state is the same before, during and after (that is the no-flicker statement, tested).
- [ ] **Step 2:** implement; the Announcements list shows a withdrawing one as gone, with the bar "Withdrawn: off the screens in 10 s".
- [ ] **Step 3:** `scripts/check-module moments`, `scripts/check-module screen`; commit `feat(moments,screen): take an announcement, a push or a window off with undo`.

### Task 7: Moments stories, undo of Remove step, Remove trigger and Reset

**Files:** `story/routes.ts:245`, `:263` (each write answers the revision it made); a small undo store `moments_story_undo` (id, previous document, revision made, expires_at = 2 minutes, as agenda's undo table) with `POST /api/moments/storyboards/undo/{undo_id}`; `story/pages.ts:208`, `:255`, `builder-steps.ts:216`, `builder-overview.ts:152`, `picker-view.ts:51-55`, `:153`; `contracts/moments.md` (storyboards: additive); test `modules/moments/test/story-undo.test.ts`.

- [ ] **Step 1:** failing tests: **done** (the step is gone, the page draws the bar); **undone** (the document equals the one before, step ids included); **time passed** (409 `undo_too_late`); **two people** (B saves between: 409 `version_conflict` naming B, nothing undone). Screens: a story's change applies at its next firing; an undo inside 10 s is not seen.
- [ ] **Step 2:** implement; `scripts/check-module moments`; commit `feat(moments): undo a story's removed step or trigger, and a reset`.

### Task 8: Games and Admin, a question in front of something reversible becomes an undo

**Files:** games `pages/crew.ts:111-132`, `crew-views.ts:272` (Ignore acts at once, its ask page goes; the undo calls the existing un-ignore); admin `event_pages.py:261`, `module_confirm.py` (switching a module off acts at once; the undo switches it on); tests `modules/games/test/crew-ignore-undo.test.ts`, `modules/admin/tests/test_module_off_undo.py`.

- [ ] **Step 1:** failing tests with done, undone, time passed (no bar after `until`; the undo is then a plain switch-on, which still works, since both are reversible at any time) and two people.
- [ ] **Step 2:** implement; `scripts/check-module games`, `scripts/check-module admin`; commit `feat(games,admin): ignore a game and switch a module off with undo`.

### Task 9: shots and the PR body

**Files:** `scripts/demo-screenshots-agenda.mjs` (Remove on the day view: the bar at 390 and 1280), `modules/screen/test/stack/` (Delete a zone: the question at 390 and 1280), `scripts/demo-screenshots-announce.mjs` (Withdraw: the bar), `scripts/demo-screenshots-groups.mjs` if a new prefix needs it.

- [ ] **Step 1:** add the shots, run `scripts/shots-local.sh --shots <names>` for the screen ones, and put each next to `undo-390.png` and `confirm-390.png` in the PR's Screenshots section.
- [ ] **Step 2:** the PR body: the sorting table above as built, the list of browser dialogs replaced (the five calls of Task 2), what a screen shows during the 10 seconds (Q2's answer, per place), the `Follow-up:` lines for the deletes with no step today, and the closing lines AGENTS.md lists.
- [ ] **Step 3:** `scripts/check-naming`, `scripts/check-tenancy`, `scripts/check-file-size` (split `studio.js` or `studio-zone.js` if either passes 400 lines); mark the PR ready.

## Size and risk

About 3,500–5,000 changed lines without lock files, in one package (under the 10,000-line limit), over several runs; every run ends with a `Progress:` note. Risk **normal**: features inside modules, additive contracts and additive migrations (nullable columns, one new table). No sign-in, rights or tenancy code changes; the undo endpoints use each place's existing right.
