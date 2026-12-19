# Plan: issue #1088: every screen box fits, looks polished, and has header chips

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans, task by task in this session (the dispatcher's flow; no subagents). Steps use checkbox (`- [ ]`) syntax. No code before the lead accepts this plan (`plan-ok`).

**Goal:** Every screen widget, in every theme, on Dashboard, Pulse, a rail and the full zone, follows one fit cascade (grow → scale to the floor → condense → pages → "+N more"), never cuts text, and wears the redesign's polish. The Dashboard merges a long list's column. One run-of-show box replaces "The coming hours" and "Coming next". Playing now becomes art banners. The header carries schedule chips. One drawn trend marker replaces every ▲ ▼ –.

**Architecture:** The cascade becomes one pure planner (`fit-cascade.ts`: numbers in, a plan out, unit-tested without a DOM). A thin DOM driver (`fit-engine.ts`) measures each box, applies the plan as data attributes and custom properties, and replaces the per-widget fits now in `screen.ts`. Which steps a widget may take is a table of profiles, keyed by its stable class, so theme templates fit the same way. The look is one base-layer sheet written against the theme tokens. Compose gains the run of show's two pages and the header chips as additive view-model fields. The shot suite gains a fit sweep that checks pages without taking PNGs, in the style of the #1007 guard run.

**Tech stack:** TypeScript and CSS in `@layer lanstage-base` (the player bundle, `modules/screen/player`), compose (`modules/screen/src/compose`), vitest (unit tests and Chromium browser tests), and the demo stack's guard run (`modules/screen/test/stack/guard.mjs`) with `packages/ui/src/layout-guard.ts`.

**Spec:** [issue #1088](https://github.com/Tammilanit/canccuplatform-next/issues/1088), the lead's handover `plans/s1-redesign/`: `FINAL.md` (the current frame for each item), `r2-style.md` (the style spec, including the trend marker and the header chips), `notes.md` and `r2-notes.md` (the cascade's exact rule, r2 §1; Playing now's rule, r2 §4), and `decisions-2026-12-11-redesign.md`. The type scale of [issue-1030](issue-1030.md) (§3) and the layout guard (#1007) are the base this builds on.

**Status:** accepted by the lead (2026-12-11), all four questions as recommended: merge only over an empty or waiting box plus the stacked run-of-show pair; chips from food orders and `quiet_hours` (a per-kind agenda flag is a follow-up); no slow scroll; dropping `agenda_timeline` from the default rotation is additive.

## Global constraints
- The floor is the type scale's `meta` step, **3.4u** (33 px at 1080 high, #1030). No text in a box goes below it. The cascade picks **scale steps** (`TYPE_STEPS` = 3.4, 4, 4.4, 5.5, 8, 16), never a size in between, so the guard's `scale` check keeps holding.
- **Text is never cut.** Only a nick may end in "…", and only once it is still too wide at the floor; the test nick is `ThisNickIsExactlyThirtyTwoChars!` (32 characters). Headings and game names shrink to their own floor (the heading step, `title` for a game name on art) and never break mid-word (`overflow-wrap: normal; word-break: keep-all; hyphens: none`).
- **Pages:** at most 3, held **8 s** each, with page dots. The last page gives its **bottom row** (all of its columns) to "+N more", N = items not shown. A column count is allowed only while the 80th-percentile name still fits whole ("4 of 5 names"). Avatars only while the row type is **≥ 44 px at 1920** (the `band` step, 4.4u, or larger). Avatars and second lines are dropped first.
- **Playing now:** sorted by players, then rows shrink to the floor (**112 px** in a hero, **92 px** in a small box, at 1080 high: 11.4u and 9.35u), then one line "+N more games · M playing". No pages.
- **Run of show:** page "Next" **12 s**, page "Hours" **10 s**.
- **Header chips:** at most **2**, nearest first, turning every **8 s**. A chip appears **30 min** before its time and leaves when its item is done. A chip never covers the clock: it shrinks to its floor first, then drops its detail.
- **Trend marker:** up `--lanstage-color-status-ok`, down `--lanstage-color-status-down`, **nothing** for no change (decision rq3). Shape 0.62 em × 0.56 em, gap 0.22 em, raised 0.065 em inline; small form 0.55 em of a big number; glow 0.12 em; count Titillium 700 at 0.8 em, tabular. Never a font glyph.
- **The polish** maps `r2-style.md`'s names to the tokens: `--primary` → `--lanstage-color-primary`, `--accent` → `-accent`, `--ok` → `-status-ok`, `--warn` → `-status-degraded`, `--down` → `-status-down`, `--text` → `-text`, `--muted` → `-text-muted`, `--bg` → `-background`. Colours are mixed with `color-mix(in srgb, … N%, transparent)`, so every preset gets the treatment in its own colours. Glows are never clipped: `overflow: hidden` goes only on text that is actually ellipsized.
- Same rules on Dashboard, Pulse, a rail and the full zone, at 1920 × 1080 and 2560 × 1440.
- Risk: **normal**. Every contract change is additive (screen.md, Widgets): new view-model fields for `agenda_now` and `clock`, and the built-in layouts' Director list. No migration.

## Review focus
1. **A theme's own template** (theme JSON `templates`) for a list widget: the engine must find its rows by the stable classes (`lanstage-widget__row`, `__name`) and fit them, or leave the box as drawn, but never break it. Test: `fit-engine.browser.test.ts` › "a theme template's rows fit by their stable classes".
2. **A late web font or a theme switch** mid-page: the box must be measured again (`measureEpoch`), and the page index must not jump back to page 1. Test: › "a restyle re-plans and keeps the page".
3. **Mirrors and previews:** two screens of a zone must show the same page and the same chip. The page index comes from the server clock (the epoch rule), never from the moment a page was drawn. Test: `fit-cascade.test.ts` › "pageAt is the same for one server time".
4. **A list that changes while paging** (Playing now counts, "still missing" shrinking): the plan is recomputed, the page index is clamped to the new page count, and "+N more" is recounted. Test: › "fewer items clamp the page".
5. **Reduced motion and the `none` level:** pages and chips swap without a cross-fade, and the trend marker only swaps. Test: `trend-marker.browser.test.ts` › "none level swaps without motion".

## Files

| File | Job |
|---|---|
| `player/src/fit-cascade.ts` (new) | The pure planner: `planCascade`, `moreCount`, `pageAt` |
| `player/src/fit-profiles.ts` (new) | Which steps each widget type may take (the profile table) |
| `player/src/fit-engine.ts` (new) | The DOM driver: measures, plans, applies; replaces the fits in `screen.ts` |
| `player/src/fit-pages.ts` (new) | Page dots and the page turn (reuses `rotation-marks.ts`'s look) |
| `player/src/fit-text.ts` (new) | The text profile: announcements, typed boxes and headings (from `fit.ts`) |
| `player/src/box-merge.ts` (new) | The Dashboard column merge |
| `player/src/header-chips.ts`, `header-chips.css` (new) | The header's chips and their turn |
| `player/src/trend.css` (new), `player/src/assets/trend.svg` (new) | The trend marker |
| `player/src/polish.css` (new, split by part if it passes 400 lines: `polish-boxes.css`, `polish-bars.css`) | The redesign's look on every widget |
| `player/src/templates-games.ts`, `games.css` | Playing now as art banners |
| `player/src/templates-living.ts`, `timeline*.css`, `hero-rail.ts` | The run-of-show box, with its two pages |
| `player/src/fit.ts`, `rows-fit.ts`, `rows-grow.ts` | Reduced to what the engine still calls; fits it replaces are removed |
| `player/src/screen.ts` | One `fitAll(root)` call instead of the fit list (lines 244–254) |
| `src/compose/widgets.ts`, `timeline.ts`, `layouts.ts`, `parts.ts` (or a new `chips.ts`) | Run of show pages; the stacked agenda pair as one box; the Director's list; clock chips |
| `contracts/screen.md` | Additive: `agenda_now.pages`/`hours`, `clock.chips`, box merge, the trend marker (Trend arrows), the Director's list |
| `docs/design/widgets.md` | The fit rules; trend markers with no "–"; the run-of-show box |
| `docs/design/screen-redesign/` (new) | The final frames (WebP), `r2-style.md`, a README naming each frame's item |
| `packages/ui/src/layout-guard.ts` | A `clipped` check: text whose ink box is cut by an ancestor's overflow |
| `test/stack/fit-sweep.mjs` (new), `test/stack/fit-fixtures.mjs` (new) | The fit sweep: every widget × counts × layouts × sizes |

## Tasks

### Task 1: The pure cascade planner

**Files:** create `player/src/fit-cascade.ts` and `player/test/fit-cascade.test.ts`.

**Interfaces:**
- Produces:
  ```ts
  type Stage = "grow" | "fit" | "scale" | "condense" | "pages" | "more";
  interface Profile { steps: readonly number[]; columns: boolean; pages: boolean; leanBelow: number; minRow?: number }
  interface Measure { width: number; height: number; u: number; widths: readonly number[]; rowAt(step: number, lean: boolean): number; gap: number }
  interface CascadePlan { stage: Stage; step: number; lean: boolean; columns: number; perPage: number; pages: number; more: number }
  function planCascade(m: Measure, p: Profile): CascadePlan
  function moreCount(items: number, perPage: number, columns: number, pages: number): number
  function pageAt(serverMs: number, holdMs: number, pages: number): number
  ```
  `widths` are the items' natural widths in u at step 1 (measured once). A step's text width is `width × step`. `steps` run from the largest down to the floor, 3.4. `leanBelow` is the step under which avatars and second lines drop (4.4).
- The algorithm, as r2-notes §1 has it: (1) one column, from the largest step down, the first step at which every row fits. That stage is `grow` above the profile's base step, `fit` at it, `scale` below it. (2) Only if one column fails at the floor and `columns`: 2, 3, … columns while the 80th-percentile width fits a column (`condense`). (3) If `pages`: pages of `perPage` at the floor, at the widest allowed column count (`pages`). (4) Past 3 pages, or with `pages` false, the last page's bottom row holds "+N more" (`more`).

- [ ] **Step 1: Write the failing tests.** Use the frames' fixtures (box 804 × 537 at 1080 high, the lobby's box, `u` 9.84; names from 1b):
  - "5 names grow": `stage === "grow"`, `step > 4`, `lean === false`.
  - "12 names scale to one column": `columns === 1`, `step >= 3.4`.
  - "24 names condense": `stage === "condense"`, `columns >= 2`, `pages === 1`.
  - "60 names page": `stage === "pages"`, `pages` 2 or 3, `step === 3.4`, `lean === true`.
  - "90 names end in +N more": with 3 columns × 9 rows, `pages === 3` and `more === 12` (r2-03d: 27 a page, the last page's bottom row is the "+12 more").
  - "moreCount": `moreCount(90, 27, 3, 3) === 12`; `moreCount(66, 22, 2, 3) === 0`; `moreCount(67, 22, 2, 3) === 3` (the bottom row of 2 slots, plus 1, are not shown).
  - "a long 80th-percentile name holds the columns back": 4 of 5 names at 30u, so one column, then pages.
  - "no pages profile goes straight to more" (Playing now): 8 games in a 92 px-floor box of 3 rows, `more === 5` with `columns === 1`.
  - "pageAt is the same for one server time"; "fewer items clamp the page" (`pageAt` with `pages` 1 is 0).
- [ ] **Step 2:** `npx vitest run player/test/fit-cascade.test.ts`: FAIL (module missing).
- [ ] **Step 3:** Implement the three functions as above. `pageAt` = `Math.floor(serverMs / holdMs) % pages`.
- [ ] **Step 4:** Run again: PASS. Commit `feat(screen): the fit cascade's planner (#1088)`.

### Task 2: Profiles and the DOM engine, replacing the list fits

**Files:** create `fit-profiles.ts`, `fit-engine.ts`, `fit-pages.ts` and `player/test/fit-engine.browser.test.ts`; modify `screen.ts`, `rows-fit.ts`, `rows-grow.ts`, `games.css`, `sparse-lists.css` and `screen.css`.

**Interfaces:**
- Consumes `planCascade`, `pageAt` (Task 1), and `measureEpoch` (`fit.ts`).
- Produces `fitAll(root: ParentNode, serverMs: number): void`, which `screen.ts` calls in place of `fitGameRows`, `growRows`, `fitAgendaRows` and, after Task 3, `fitTyped`, `fitAnnouncements` and `fitHeads`. `PROFILES: Record<string, Profile>` maps a widget type to its profile. The box gets `data-fit-stage`, `data-fit-lean`, `data-fit-page` and the custom properties `--lanstage-fit-step` and `--lanstage-fit-cols`. Rows off the page get `lanstage-widget__row--off`, as now. The "+N more" row is `lanstage-widget__row--more`.
- Profiles: `now_playing` (rows on art, `columns: false`, `pages: false`, `minRow` 11.4u in a hero and 9.35u in a box); `top_games` (`pages: false`; "Other games" stays the "+N more" row it is now); `voice_rooms`, `leaderboard` and the lobby list (`columns: true`, `pages: true`); `agenda_now`'s schedule (`columns: false`, `pages: false`, "+N more on <day>"). A type without a profile falls back to the text profile (Task 3).

- [ ] **Step 1: Write the failing browser tests.** Draw the default template in a 1920 × 1080 page with the fixtures of Task 7, then check:
  - "every count fits": for 1, 5, 12, 24, 60 and 90 items in a Dashboard box, no `overflows(box)`, `readable(box)` holds, and no text node is clipped.
  - "the 32-character nick ends in … at the floor, and only it".
  - "+N more counts what is not shown".
  - "a theme template's rows fit by their stable classes".
  - "a restyle re-plans and keeps the page".
  - "Playing now keeps 5 games before folding" (#977's rule, as now).
- [ ] **Step 2:** Run them: FAIL.
- [ ] **Step 3:** Implement. A box is planned again only when its key changes (size, item count, `measureEpoch()`), as `rows-fit` keys it now. Page dots and the 8 s turn go in `fit-pages.ts`, drawn like the rotation marks, with the turn line filling across the hold and a 0.4 s cross-fade (a swap at `none`). Remove `fitGameRows`, `growRows` and `fitAgendaRows`, and keep `overflows` and `readable` (exported from `rows-fit.ts`, used by the engine).
- [ ] **Step 4:** Run the new tests, then the player's existing fit, rows and sparse-list tests: PASS (update an old test only where its rule is the one #1088 replaces; say so in the PR).
- [ ] **Step 5:** Run `scripts/shots-local.sh --changed` (its per-shot mode takes 1920 × 1080 only). Commit `feat(screen): one fit engine for every list box (#1088)`.

### Task 3: The text profile for every other widget

**Files:** create `fit-text.ts`; modify `fit.ts`, `claims.css`, `hero.css`, `box-fill.css` and `food.css`; add tests to `player/test/fit.test.ts`.

**Interfaces:** `fitText(box: HTMLElement): void`, called from `fitAll` for every box without a list profile. Steps are the scale's, not `fit.ts`'s `STEPS` (1 … 0.5): grow one step while it fits (a short announcement, one countdown), else step down to the floor. Headings and game names have their own floors (`heading`, `title`). `fitHeads`, `fitTyped` and `fitAnnouncements` move here, and `fit.ts` keeps `measureEpoch`, `restyled` and `markWide`.

- [ ] **Step 1: Failing tests** in `fit.test.ts`: "a long announcement steps down to 3.4u and never below"; "a game name shrinks to its floor and does not break mid-word" (the name "Demo Quest: The Long Winter Campaign" in a Dashboard box); "a short countdown grows a step".
- [ ] **Step 2:** FAIL. **Step 3:** Implement, and remove the old step functions. **Step 4:** PASS, and the claims and hero tests too. Commit `feat(screen): text boxes fit on the type scale (#1088)`.

### Task 4: The trend marker

**Files:** create `trend.css` and `assets/trend.svg` (a soft-cornered equilateral triangle, as `src/trend.mjs` in the handover draws it); modify `widgets.css`, `games.css`, `show.css`, `tourney-moments.css`, `templates-show.ts` and `templates-games.ts`; test `player/test/trend-marker.browser.test.ts`.

**Interfaces:** a stable class `lanstage-trend` with `data-trend="up|down"`, an optional `lanstage-trend__count`, and a `lanstage-trend--small` form after a big number. The shape is a `mask-image: url(trend.svg)` on `::before` (a bundle file, so the CSP needs no `data:`), filled with `currentColor`. The glow is `filter: drop-shadow(0 0 0.12em currentColor)` on the element, not on the masked pseudo-element, so it is not clipped. Down is the same mask turned 180°. With no change the template draws nothing (the move field is absent).

- [ ] **Step 1: Failing tests:** "no ▲▼– glyph is drawn on any widget" (a scan of every rendered text and of every `::before`/`::after` `content` for `▲`, `▼` and `–` used as a trend); "the marker centres in the cap band" (its centre within 0.08 em of the text's cap-band middle); "no change draws nothing"; "none level swaps without motion".
- [ ] **Step 2:** FAIL. **Step 3:** Implement, and replace each glyph in the files above. **Step 4:** PASS. Commit `feat(screen): one drawn trend marker in place of ▲▼– (#1088)`.

### Task 5: Playing now as banners

**Files:** `templates-games.ts`, `games.css` (split `games-banner.css` if it passes 400 lines), `src/compose/widgets.ts` (the view gives each game `art_url`, two `facts` and the first two nicks, where it has them; all additive), and tests `test/compose-playing.test.ts` and `player/test/fit-engine.browser.test.ts`.

**Interfaces:** each row: the art (the game's cover, as `hot_game` and the stage read it), the name in the display font, the count with `lanstage-trend--small`, two facts, letter avatars and the first two nicks plus "+N" (only where the zone allows names, as now). Sorted by players. The "+N more games · M playing" row names the next two games when in a hero.

- [ ] **Step 1: Failing tests:** compose sorts by players and passes `art_url`; the browser test checks 5 games all fit in the Pulse hero, 8 games show 5 rows and "+3 more games" (frame r2-10b), 8 games in a small Dashboard box show 2 rows and "+6 more games" (r2-10c), and 8 in the Pulse rail show 3 rows and "+5 more games" (r2-10d).
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS. Commit `feat(screen): Playing now as art banners (#1088)`.

### Task 6: One run-of-show box, and the Dashboard merge

**Files:** `src/compose/widgets.ts`, `timeline.ts`, `layouts.ts`, `state.ts`; `player/src/templates-living.ts`, `templates.ts`, `hero-rail.ts`, `timeline.css`; create `box-merge.ts`; tests `test/compose-timeline.test.ts`, `test/compose-layouts.test.ts`, `player/test/box-merge.browser.test.ts`.

**Interfaces:**
- `agenda_now`'s view gains `pages: ["next", "hours"]` and `hours` (the `agenda_timeline` view as it is now). Its template draws page "Next" (the next item big with "in 12 min", then the short day schedule with day headings and "+N more on Saturday") and page "Hours" (the timeline with its now line), turned with `pageAt` at 12 s and 10 s. The heading is "Run of show".
- The built-in layouts' Director list drops `agenda_timeline`. A zone or theme that still lists `agenda_timeline` draws it as the run-of-show box opened on "Hours", so nothing it names breaks.
- Compose: when one zone draws `agenda_now` and `agenda_timeline` in two regions stacked in one column (the same `column` and `columns`, rows adjacent), the composed state carries one region over both cells, holding `agenda_now` with both pages (`compose/boxes.ts`'s cell rule, as `waiting.ts` gives cells to the box beside).
- Player `mergeColumn(root): void`: a list box whose plan is `condense`, `pages` or `more` in its own box takes the stacked partner's cells (`grid-row` over both) when the partner is empty or waiting (Question 1), and gives them back when its plan in the half box would be `fit` or better. A short list grows instead (Task 2's `grow`).
- [ ] **Step 1: Failing tests:** compose merges the stacked agenda pair into one region (Dashboard's `voice`/`rail` column in frame 01c) and the Director list has no `agenda_timeline`; the player turns Next → Hours at 12 s and Hours → Next at 10 s from `serverMs`; and `mergeColumn` merges a 24-item list over an empty partner and leaves a 3-item list in its half box.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS. Commit `feat(screen): one run-of-show box, and a long list takes its column (#1088)`.

### Task 7: Header chips

**Files:** create `src/compose/chips.ts`, `player/src/header-chips.ts` and `header-chips.css`; modify `src/compose/widgets.ts` (the `clock` view) and `state.ts` (the food read for a zone whose header has a clock); tests `test/compose-chips.test.ts` and `player/test/header-chips.browser.test.ts`.

**Interfaces:** `headerChips(orders: FoodOrder[], items: AgendaItem[], now: Date, facts: ZoneFacts): Chip[]`, where `Chip = { kind: "food" | "quiet_hours"; label: string; text: string; time: string; detail: string | null; at: string }`. It goes in the `clock` view as `chips` (additive). Sources (Question 2): open food orders with a target time, and public `quiet_hours` items of the zone, from 30 min before until done. The player draws up to 2 to the left of the date and time, nearest first, turning every 8 s by `pageAt`. Under pressure a chip shrinks to the floor, then drops `detail`, and is never drawn over the clock.
- [ ] **Step 1: Failing tests:** compose: "a chip appears 30 min before and leaves when done", "nearest first, at most 2 shown at once of 3 due"; player: "the clock's box is never overlapped" (the rect test at 1920 and 2560), "the detail drops before the chip leaves the clock's room".
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS. Commit `feat(screen): schedule chips in the header (#1088)`.

### Task 8: The polish on every widget, in every theme

**Files:** create `polish.css` (split by part if it passes 400 lines) in `@layer lanstage-base`, imported last in `player.css`; touch theme CSS in `events/demo/themes/*/css/` only where a theme's own rule blocks the base look it should keep (name each one in the PR).

**What:** `r2-style.md`'s Boxes, Cards, Bars, Text and glow, Chips, and Avatars sections, with the token map in the Global constraints: the 135° tinted fill at 84 %, the 2 px border and glow by role (story, peak, announcement), gradient bars with glow (tracks at 14 %, slot bars, chart bars), heading glow, big-number glow, avatars with a ring, and phase chips. The stage's sky and glows apply only where the theme has no backdrop of its own. The motion section rides on the existing levels (`--lanstage-fx-*`).
- [ ] **Step 1: Failing test** in `player/test/polish.browser.test.ts`: in each of the 8 presets, a box's computed `background-image` is a gradient, its `box-shadow` is not `none`, and no element with a text-shadow sits under an `overflow: hidden` ancestor unless it is ellipsized.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS. Commit `feat(screen,theming): the redesign's polish on every widget (#1088)`.

### Task 9: The fit sweep in the shot suite, and the guard's `clipped` check

**Files:** `packages/ui/src/layout-guard.ts` (a new `LayoutCheck` `"clipped"`: text whose ink rectangle is cut by an ancestor's overflow box, other than an ellipsized nick), its test; create `test/stack/fit-fixtures.mjs` (fixtures of 1, 5, 12, 24, 60 and 90 items for every widget type that lists, one with the 32-character nick) and `test/stack/fit-sweep.mjs` (every widget on Dashboard and Pulse, in the hero, a box and the rail, at 1920 × 1080 and 2560 × 1440, each checked by `layoutProblems`, no PNG); wire it into the `guard` group (`docs/ci.md`, Tiers; `scripts/demo-screenshots-groups.mjs` if the group map needs it). Add PNG shots only for the frames' views: Dashboard (01c), Pulse 5 and 8 games (r3-10a, r2-10b), the small box (r2-10c), the rail (r2-10d), run of show Next and Hours (10a, 10b), and the header with two chips.
- [ ] **Step 1:** Write the `clipped` check's unit test, which must fail on a glow clipped by `overflow: hidden`. Run it: FAIL. Implement it: PASS.
- [ ] **Step 2:** Run the sweep locally on its own stack (`scripts/shots-local.sh --shots 'fit-*'`, bounded by `timeout 590`). Every case must pass, or the failure names the widget, count, layout and size; fix it in the task that owns that widget.
- [ ] **Step 3:** Commit `test(screen): the fit sweep over every widget, count and size (#1088)`.

### Task 10: Docs

**Files:** `docs/design/screen-redesign/` (each frame `FINAL.md` names, converted to WebP with the Playwright image's tools or `cwebp` at quality 80; `r2-style.md`; a README listing each frame by item; the no-event-names check must pass on every frame, so look at each one, since the built shots on 01c are masked), `docs/design/widgets.md` (a "Fit rules" section with the cascade, box merge, the run of show, trend markers with nothing for no change, and header chips), and `contracts/screen.md` (the additive fields and rules of Tasks 5–7).
- [ ] Run `scripts/check-event-names`, `scripts/check-naming` and `scripts/check-file-size`. Commit `docs(screen): the redesign's frames, style spec and fit rules (#1088)`.

### Finish
- [ ] Re-read the issue's Do, Tests and Done when, item by item. Run `scripts/check-module screen`, `theming` (if touched) and `ui`, then the repo checks. Update the PR body (the feature list ticked, `Decisions made:` naming the answers to the questions below), mark it ready, and stop for the independent review and the lead's plan-vs-build check.

## Questions (each with the recommendation the plan follows)

1. **Box merge when the partner box has content.** The rule "a list that needs more than half a column takes the full column" hides the stacked box's own widget. **A (recommended):** merge only over an empty or waiting partner, and always for the run-of-show pair (Task 6). Otherwise the list pages in its own box, so no widget disappears. B: merge over any partner, and its widget joins the merged box's turns. C: merge over any partner, and its widget is hidden while merged.
2. **Header chips' sources.** The spec names food orders "and similar timed items (a delivery, quiet hours, a bus)", but the agenda has no field that marks an item as a chip. **A (recommended):** food orders and the built-in `quiet_hours` kind now. A per-kind "header chip" flag in the agenda becomes a `Follow-up:` (it changes the agenda's contract and the admin form). B: every public agenda item of a short-item kind the organiser picks (a screen setting). C: food only.
3. **Feeds and the slow scroll.** The cascade allows "a slow scroll only for feeds". No list on the screens today is a feed; the ticker already crawls. **Recommended:** build no scroll mode now (lean scope); a feed widget gets one when it exists.
4. **`agenda_timeline` in the built-in Director list.** It is dropped from the default rotation and lives on as the run of show's "Hours" page. The type and its view stay, so this is additive, not a breaking change. **Recommended:** the reviewer confirms that reading.

## Size and order
About 5,000–7,000 changed lines, without the WebP frames: one package, built over several runs in the task order above. Each task leaves the screen green. Tasks 1–3 come first because every later task fits through the engine. The issue's two follow-on tickets (the tournament takeover, then the reveal frames) build the tournament frames on this engine, the marker and the polish.
