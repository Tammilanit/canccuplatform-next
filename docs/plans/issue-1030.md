# Plan: issue #1030: one type scale for all boxes, 5-row lists, "peak: 4 players", trend arrows in lists

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans, task by task in this session (the dispatcher's flow; no subagents). Steps use checkbox (`- [ ]`) syntax. No code before the PO accepts this plan (`plan-ok`) and #1023 has merged.

**Goal:** The screens draw text in a few named sizes, each a fixed share of the screen, the same in every box and every theme. List boxes show 5 rows at 1920 and 2560. Top games says "peak: 4 players". Every list and presence number carries a trend arrow.

**Architecture:** The study comes first, then six size steps in `--lanstage-u`, derived from a cited legibility rule. One player stylesheet assigns them to roles with `!important`, so a theme keeps its fonts and colours but not its sizes. Every fitting mechanism in the player picks a step, never a size in between, and the #1007 layout guard gets a `scale` check that flags any box text off the scale. The list moves (▲2, ▼1, new) come from one compose helper shared by Top games, Playing now and Voice rooms; Right now's check-ins get a trend like the other counts.

**Tech stack:** CSS in `@layer lanstage-base` (the player bundle, `modules/screen/player`), TypeScript (player and compose), Valkey (the kept counts), vitest with Chromium browser tests, the demo stack's guard run (`modules/screen/test/stack/guard.mjs`).

**Spec:** [issue #1030](https://github.com/Tammilanit/canccuplatform-next/issues/1030) (the PO's review of the live screen, Synthwave at 2560 × 1440, 2026-12-08), on top of main at 5934608: [screen.md](../../contracts/screen.md) (Widgets, Trend arrows, Full boxes), [theming.md](../../contracts/theming.md) (the guards of #1006 and #1007), [screen.css](../../modules/screen/player/src/screen.css) (the unit), the layout guard ([layout-guard.ts](../../packages/ui/src/layout-guard.ts)).

**Status:** the study and this plan, for the PO's OK (the issue's mini design gate). The build waits for #1023 (it touches the same CSS: Top games' names, the Info text, the headings) and for `plan-ok`.

## 1. The study: what the screens draw today

Measured in Chromium on the demo stack with the guard's own fixtures, in the default and Synthwave themes. The views: the Dashboard with eight live widgets, Playing now in a box and in the hero, and the coming hours; the Pulse as seeded, with Top games and Right now in the hero and Voice rooms in the rail; Portrait as seeded, with Right now, and with Top games and Voice rooms in the rail. Each view was measured at 1920 × 1080 and 2560 × 1440, portrait at 1080 × 1920. The full table, one row per widget part, is [issue-1030/inventory.md](issue-1030/inventory.md). The shot sheets are [Dashboard](issue-1030/sheet-dashboard.jpg), [Pulse](issue-1030/sheet-pulse.jpg) and [Portrait](issue-1030/sheet-portrait.jpg).

Sizes are in `u` (1 % of the layout's short side inside the safe inset: 9.84 px at 1080, 13.12 px at 1440).

| Finding | Evidence |
|---|---|
| **33 different sizes** across the views; **10–13 on any one screen** | Dashboard at 1920: 2.8, 2.9, 3.4, 3.6, 3.8, 4, 4.4, 4.6, 5.5, 6.2, 6.8, 8.8. In the CSS, 279 `font-size` declarations hold about 60 different expressions |
| Row text differs per list: Top games 3.6, Playing now 3.7–4.4, Voice rooms 4.4 on the Dashboard, 6.2 in the Pulse rail and 5.3 in portrait | `rows-fit.ts` shrinks Playing now (0.95…0.6), `rows-grow.ts` grows short lists up to 3×, and `box-grow.ts` grows portrait boxes by up to 4/3 |
| Below the 3.4u floor that screen.css states: the coming hours' rows 2.9, Top games' subtitle, moves and tags 2.8, the graph's axis 3.0 | inventory rows `agenda_timeline *`, `top_games subtitle/move/tag`, `activity_graph gridline/hour` |
| **Synthwave's headings do not scale**: 3.0u at 1920 but 2.3u at 2560 | `synthwave.css` sets `__title` to `1.875rem`. Arcade, Terminal, Esports and Level-up also size text in `rem` |
| Hero numbers vary by box: the countdown 8.8 on the Dashboard and 18.2 in the Pulse hero; Right now 6.8 in a box and 14 in the Pulse hero | `box-fill.css` sizes them by `cqh`/`cqw` between floors and caps |
| Top games fits **3 games** and "Other games" in its 4 × 5 Dashboard box; with the bot's `peak_players` (the PO's live screen) each row takes two lines in its hours column | `templates-games.ts` draws the peak under the hours; the subtitle line and the bar under each name take height too |
| Playing now fits 5 and "Other games" only by drawing its rows tight and its unit at 0.85 in the hero | `rows-fit.ts`, `data-rows-tight` |

## 2. The viewing assumption and the legibility rule

**Assumption (the issue's):** the big screen is a 65–100″ TV (image height H = 0.81–1.25 m) or a projection 2–4 m wide (H = 1.13–2.25 m), read from about 3–15 m. What matters is the viewing ratio D/H, the distance over the image height. A screen sized for its room puts the hall's back at about 7H: a 4 m projection read from 15 m is 6.7H, a 100″ TV from 8.7 m is 7H, and a 65″ TV from 5.7 m is 7H.

**Rule:** a character can be read when its height subtends at least 1/200 of the viewing distance, about 17′ of arc. That is AVIXA's acuity factor of 200 for Basic Decision Making in the display-image-size standard, [ANSI/AVIXA V202.01:2016 (DISCAS)](https://www.avixa.org/standards/discas-calculators/discas). It sits inside the ergonomics range for character height of 16′ minimum and 20–22′ preferred, used by [ISO 9241-303:2011](https://webstore.ansi.org/preview-pages/ISO/preview_ISO+9241-303-2011.pdf) and ANSI/HFES 100-2007; see also the [handbook chapter on text legibility](https://www.taylorfrancis.com/books/e/9781315098128/chapters/10.1201/b22361-52), which puts the safe range at 20–22′ and an acceptable one at 16–18′. Character height is taken as the cap height, about 0.7 of the font size for the faces the themes use (system-ui, Inter, Titillium Web). The two standard texts are paywalled: the 200 factor is AVIXA's published constant, and the 16′/20–22′ figures are as secondary sources cite them.

**So** a size of `s` u reads to **D = 200 × 0.7 × 0.00911 × s × H ≈ 1.27 s × H**. Read the other way, a reader at D needs `s ≥ D / (1.27 H)`.

| Who reads it | Viewing ratio needed | Minimum size |
|---|---|---|
| What people look for from the back: the time of the next thing, a count, the name of what's on | 7H (the hall's back) | 5.5u |
| Hero numbers, meant to be caught at a glance from anywhere, smaller screens in big halls included | 10H | 7.9u |
| Box headings and list rows, read by someone who turns to the screen in the hall | 5H (100″ at 6.2 m, a 4 m projection at 11 m) | 3.9u |
| Meta (units, windows, "peak 231 · 01:30", axis labels), read when close | 4H (100″ at 5 m, 65″ at 3.2 m: the near end of the range) | 3.1u |

The readable floor that CI checks (2.5 % of the short side, 2.74u, `readability.mjs`) stays as the hard floor. The scale sits above it.

## 3. The proposal: one scale

| Role | Size | px at 1080 / 1440 / 2160 | Reads to | What takes it |
|---|---|---|---|---|
| `meta` | 3.4u | 33 / 45 / 67 | 4.3H | units, windows, peaks, places' separators, axis labels, the coming hours' rows, state words ("now", "next"), moves and tags, the ticker's label, the date |
| `heading` | 4u | 39 / 52 / 79 | 5.1H | each box's one heading (`__title`, #1006) |
| `row` | 4u | 39 / 52 / 79 | 5.1H | every list row (rank, name, count), a countdown's start and place, the next item's name |
| `band` | 4.4u | 43 / 58 / 87 | 5.6H | the header's event name, the ticker's text (landscape) |
| `title` | 5.5u | 54 / 72 / 108 | 7.0H | the main line of a box: the item on now, times people look for, the clock, a box's headline, Wi-Fi's name, the portrait ticker |
| `number` | 8u | 79 / 105 / 157 | 10.2H | a box's hero number (Right now's counts, a countdown's digits), a large hero's headline |
| `display` | 16u | 157 / 210 / 315 | 20H | the main number of a large hero (a hero of 8 × 8 cells or more: Pulse, Split, Hero, a grown showcase) |

`heading` and `row` share a size but not a look: the heading keeps its case, spacing, weight and colour (#1006). There are six sizes in all.

**Decisions** (each is the reviewer's to check against the shots):

| # | Decision | Reason |
|---|---|---|
| D1 | The steps are custom properties `--lanstage-type-meta`, `-heading`, `-row`, `-band`, `-title`, `-number`, `-display`, each `calc(<n> * var(--lanstage-u))`, set on `.lanstage-layout > *` in a new `player/src/type-scale.css` (`@layer lanstage-base`) | One place for the scale; a theme's own template elements size their text with these tokens |
| D2 | The role rules (which class takes which step) are `!important` in `lanstage-base`, as #1006's box guards are. A theme's `font-size` on a platform class then has no effect; fonts, weights, case, spacing and colours stay the theme's | The issue: "a theme may change fonts and colours but not these sizes"; the mechanism theming.md already documents |
| D3 | **A fit picks a step, never a size in between.** `fit.ts` (`fitAnnouncements`, `fitHeads`, `fitTyped`: announcements, claims and headings in boxes), `box-fill.css` (the countdown and Right now), `overlay-room.ts` (`fitBand`), `timeline-fit.ts`, `rows-fit.ts` and `rows-grow.ts` choose the largest step that fits, down to `meta`, by setting `data-lanstage-step` on the part; no `cqh`/`cqw`/`--lanstage-fit` in a box text's `font-size` | Keeps the boxes whole (#980, #1006) without new sizes |
| D4 | **Lists never scale:** `rows-fit.ts` keeps its fold and its tight rows (`data-rows-tight`) but drops its unit `SCALES`. `rows-grow.ts` keeps one step: a list of 1–2 rows draws its rows at `title`, and a lone row's count at `number` (the #980 card). Otherwise the rows spread over the box at `row` | "The same in every box"; the PO's #980 complaint (an empty foot) stays solved by spreading |
| D5 | **Portrait takes the same scale:** `box-grow.ts`'s 4/3 steps go for text, and the portrait ticker's run takes `title` to fill its taller band (screen.css's 4/3 band unit goes) | `u` is the short side in both orientations, so a turned panel shows the same letters; #984's small Right now numbers are now `number` (8u, against 6.8u) |
| D6 | **The large hero** (a hero region of 8 × 8 cells or more) draws its main number at `display` and its headline at `number`; everything else as in any box | The Pulse's countdown keeps its poster look (18.2u today); one rule names when |
| D7 | **Out of the scale:** regions `full`, `overlay` and `backdrop` (takeovers, overlays, the stage), the Ambient layout (contracts/screen.md: "no boxes, large type"), and images. The guard skips them | The issue is about boxes; takeovers fit one message to the whole screen |
| D8 | Box padding goes from 2.4u to 2u top and bottom; the sides stay 2.8u. The guard's padding check (0.4 % of the short side) still holds | Gives the 5-row lists their last 0.8u (Section 4) |
| D9 | The guard's new check `scale`: every text in a box whose computed `font-size` differs by more than 0.5 px from every step (× the box's `--lanstage-u`) is a problem: "its text is 31 px, off the scale (meta 33, row 39, …)". It runs in the demo stack's guard run and the Theme studio's preview (layoutSummary) | The issue: "extend the #1007 layout guard to flag any text outside the scale" |
| D10 | Themes: the demo themes (`events/demo/themes/*`) drop their `rem` sizes on platform classes, and their own template elements (`t-arcade-hiscore`, `t-clock` and others) use the tokens. theming.md lists the scale among the guards | The guard would flag them; Synthwave's 2.3u heading is the PO's bug |

### Before and after (the Dashboard, with the proposed scale)

The after shots are the before views with the scale applied by a prototype stylesheet, injected only for these shots and never committed. It also sets the decisions of Section 4 that CSS can show: Top games' window beside the heading, the bar under the name, the tag not drawn. Today's Dashboard draws 11–13 sizes; with the scale it draws 5 (3.4, 4, 4.4, 5.5, 8), in both themes at both sizes. Top games then shows **5 games and "Other games"** (3 today), Playing now 5 and "Other games" without shrinking, and Voice rooms all of its rooms.

| | Before | After |
|---|---|---|
| Default, 1920 × 1080, Playing now in a box | ![](issue-1030/before-default-playing-8-box-1920x1080.jpg) | ![](issue-1030/after-default-playing-8-box-1920x1080.jpg) |
| Default, 2560 × 1440 | ![](issue-1030/before-default-playing-8-box-2560x1440.jpg) | ![](issue-1030/after-default-playing-8-box-2560x1440.jpg) |
| Synthwave, 1920 × 1080 | ![](issue-1030/before-synthwave-playing-8-box-1920x1080.jpg) | ![](issue-1030/after-synthwave-playing-8-box-1920x1080.jpg) |
| Synthwave, 2560 × 1440 (the PO's screen) | ![](issue-1030/before-synthwave-playing-8-box-2560x1440.jpg) | ![](issue-1030/after-synthwave-playing-8-box-2560x1440.jpg) |
| Synthwave, 2560 × 1440, eight live widgets | ![](issue-1030/before-synthwave-pool-8-2560x1440.jpg) | ![](issue-1030/after-synthwave-pool-8-2560x1440.jpg) |
| Default, 1920 × 1080, eight live widgets (Playing now in the hero) | ![](issue-1030/before-default-pool-8-1920x1080.jpg) | ![](issue-1030/after-default-pool-8-1920x1080.jpg) |

The last row shows what is left for the build: in the Dashboard hero, the turn marks keep a row's height at the foot, so Playing now there holds 4 games and "Other games" (D11).

## 4. List boxes show 5 rows

The list boxes: **Top games, Playing now, Voice rooms** (the PO's "top voice channels": the busy voice rooms, at most 6) and **Standings** (`leaderboard`). "5 rows" means five named rows, then "Other games" when more were sent, as Playing now does since #977 (C1).

The budget, for a Dashboard box (4 × 5 cells: 596 × 400 px at 1920, 40.5u high). The content after D8's padding is 36.3u. The heading takes 4 × 1.15 + 1 gap = 5.6u, which leaves 30.7u. Six lines at `row` (4 × 1.15 = 4.6u) with 0.5u gaps take 30.1u, so they fit. The same box at 2560 is the same in `u`.

| # | Decision | Reason |
|---|---|---|
| D11 | The Dashboard hero's turn marks sit in the box's foot padding (dashboard.css, `marks-room.ts`), not in a row of their own, so the hero holds the 5 rows as well | Playing now plays in the hero (the after shot's last row) |
| D12 | **Top games:** the window moves beside the heading, at `meta`, as "last 96 h" (the hours' unit `h` is on every row); the bar is a 0.35u line under the name inside the row's height; a `new` tag goes in the move column (`new` instead of ▲n); `rising` is no longer drawn (▲2 says it); a name still wraps to two lines rather than be cut (#1006), and the last row folds instead | Each row is then one line; the prototype shows 5 + "Other games" |
| D13 | Playing now, Voice rooms and Standings: rows at `row`, rows close (`data-rows-tight`) by default, the box's rows folding last-first (games into "Other games"; rooms and standings without a sum, the rest on the hub as the rail's run of show) | One rule for every list |
| D14 | Other usual boxes: the Pulse rail (about 600 × 480 at 1920) holds 6 named rows; the portrait rail (about 1080 × 330) holds 4 named rows and "Other games". Those are the sizes, not targets | The issue's target is 1920 and 2560 landscape; portrait is listed so nobody reads it as a regression |

## 5. Labels

| # | Decision | Reason |
|---|---|---|
| D15 | Top games' peak reads **"peak: 4 players"** ("peak: 1 player" for one): the most players of that game at once in the window. It is drawn as its own column, at `meta`, where the row has room for it: a box 8 cells wide or more (the Pulse hero, Online over Voice's cells). In a 4-column box it is left out of the row (C2) | 55u of row width holds the rank, the name and "412 h ▲1"; "peak: 4 players" needs another 25u, which leaves the name 5u, or a second line per row, which leaves 3 games (today's problem) |

## 6. Trend arrows: the bar stays, arrows everywhere

| # | Decision | Reason |
|---|---|---|
| D16 | **Lists show their move on the list** with Top games' existing mark (`lanstage-widget__move--up/down` with `moved`, games.css): ▲2, ▼1, `new`; none when the place did not change. One compose helper, `src/compose/list-move.ts` `placeMove(place: number, before: number | undefined)`, replaces Top games' own code (`top-games.ts`) | "Reuse what exists … rather than adding a second mechanism" |
| D17 | **Top games:** the move against an hour ago, as today | Unchanged |
| D18 | **Playing now:** each game's place now (the list as sent, by players) against its place in the list ranked by each game's average players over the 10 minutes before the last 10 (`trendOf`'s earlier window, from the 25 minutes of kept counts, `bot-live.ts`). `new`: no players in that window. No arrows under 20 minutes of counts. The window ends at a whole minute, so a move holds at least 60 s | The trend rule's windows, so the list and the counts agree and nothing flickers |
| D19 | **Voice rooms:** the same, by member count; Screen keeps each `bot.voice.counted` (room names and counts, no people) 25 minutes in Valkey per event, as it keeps the games' counts | No history is kept for voice today |
| D20 | **Presence (Right now):** `online_trend`, `in_voice_trend` and `members_trend` as today (the average of the last 10 minutes against the 10 before, at least 2 and 3 %). New: `checked_in_trend` by the same rule on the check-in counts Screen reads (kept 25 minutes), which is `up` or `flat` in practice. Flat draws no mark (design v8, fix 4; C3) | The issue's "rate of change over a stated window": the window is stated as 10 minutes against 10 |
| D21 | Playing now's per-game `trend` (on its players) stays in the view model; the default template draws the move instead | Removing a field would be a breaking contract change; nothing needs it gone |

## Contracts and risk

- **screen.md (additive):** in Widgets, `now_playing` games and `voice_rooms` rooms gain `move`, `moved` and `tag` (`new`) as `top_games` has them, and `stats` gains `checked_in_trend`. The Trend arrows section gets the "move on the list" rule (D16–D20), and Full boxes the 5 rows (D13). The sentence "`checked_in` carries none" becomes the new rule. Nothing is removed or renamed.
- **theming.md:** the type scale (its tokens and roles) joins the guards of #1006: a theme's size on a box's text has no effect, and a theme's own elements use the tokens. #1020 shipped its box guards the same way at Risk normal. Themes lose a way to size text, so the reviewer may judge this breaking. If so, that wording is its own PR, merged first.
- **No migration.** The kept voice and check-in counts are Valkey keys with a TTL.
- **Risk: normal** (features inside screen and theming, additive contract fields, the #1020 precedent), unless the reviewer raises the theming change.

## Choices for the PO (the plan builds the recommendation; say so if another)

- **C1:** "5 rows" = five named rows, then "Other games" (recommended, as #977), or five lines with "Other games" among them.
- **C2:** Top games' "peak: 4 players" in a 4-column box: left out of the row (recommended; shown in wider boxes), or two-line rows with 3 games, or on the leader's row only.
- **C3:** a flat presence count: no mark (recommended, design v8 fix 4), or a flat mark (▶).
- **C4:** portrait: the same scale (recommended, D5), or keep #984's growth as one step (`row` → `title`).
- **C5:** the large hero's `display` step (16u) for the Pulse countdown and its Right now numbers (recommended, D6), or the same `number` (8u) as in every box.

---

## Build

**Global constraints** (from the issue and AGENTS.md):
- The steps are 3.4, 4, 4.4, 5.5, 8 and 16u, assigned to roles as in Section 3. Nothing in a box draws a size off them (the guard's `scale` check, ±0.5 px).
- Nothing in a box goes under the readable floor (2.5 % of the short side, `readability.mjs`).
- At 1920 × 1080 and 2560 × 1440, in every shipped theme, the Dashboard's Top games, Playing now (in a box and in the hero) and Voice rooms show 5 named rows (6 rooms when sent) before anything folds.
- Labels: "peak: 4 players", "peak: 1 player"; the moves ▲n, ▼n, `new`.
- Additive contract changes only; the theming wording goes first in its own PR if judged breaking.
- No file over about 400 lines (`scripts/check-file-size`): `games.css`, `widgets.css`, `box-fill.css` and `screen.css` are near it, so the type rules go in `type-scale.css` and old size rules are deleted, not overridden.

**Review focus** (what no task's own test is likely to catch):
1. A long game or room name (two lines) in a full list: the fifth row folds, nothing is cut and no line runs into the turn marks. The test is in Task 4.
2. A theme with a large safe inset or gap (Level-up, Arcade): the header and ticker bands still hold `band`/`title` text. `fitBand` steps down to `row`, then `meta`, never cutting. The guard run covers it (Task 2).
3. An announcement or claim with a long text in a Dashboard box: `fit.ts` steps `number` → `title` → `row` → `meta` and then clamps lines, never a size in between. The test is in Task 3.
4. The first 20 minutes after a restart or with a new bot: no moves, no `new` on every row. The test is in Task 5.
5. Studio's Theme preview: a draft theme that sizes a title in `rem` shows the `scale` problem in its guard summary rather than drawing differently. The test is in Task 2.

### Task 1: the scale check in the layout guard

**Files:** Modify `packages/ui/src/layout-guard.ts`; Test `packages/ui/test/layout-guard.browser.test.ts`.

**Interfaces:** Produces `export const TYPE_STEPS = [3.4, 4, 4.4, 5.5, 8, 16] as const` and the `LayoutCheck` value `"scale"`. `layoutProblems` closes over nothing (Playwright sends its text), so the steps are repeated inside it with a comment that names `TYPE_STEPS`, and a test holds the two equal.

- [ ] **Step 1: Write the failing tests:** `a text off the scale is a scale problem` (a box whose `--lanstage-u` is 10px, a `<p>` at 31px → one problem `{ check: "scale", detail: /31 px, off the scale/ }`); `every step is on the scale` (texts at 34, 40, 44, 55, 80 and 160 px → none); `a full region, an overlay and Ambient are not checked`; `the steps inside layoutProblems are TYPE_STEPS`.
- [ ] **Step 2: Run** `npx vitest run test/layout-guard.browser.test.ts` in `packages/ui`: FAIL (no `scale` check).
- [ ] **Step 3: Implement:** for each text line of a checked box (the loop that already walks them), compare `parseFloat(fontSize)` with `step × u` for each step, where `u` is the computed `--lanstage-u` of the text's element (a list's or a band's own unit is the box's here, as no unit scales any more), with a tolerance of 0.5 px. Skip regions whose role is `full`, `overlay` or `backdrop`, and `.lanstage-layout--ambient`. Name it in `layoutSummary`.
- [ ] **Step 4: Run** the same: PASS. **Commit** `feat(ui): the layout guard flags box text off the type scale (#1030)`.

### Task 2: the scale and the roles in the player

**Files:** Create `modules/screen/player/src/type-scale.css` (tokens D1, role rules D2, padding D8, large hero D6). Modify every box text's `font-size` in `modules/screen/player/src/*.css` (`screen.css`, `widgets.css`, `games.css`, `sparse-lists.css`, `box-fill.css`, `dashboard.css`, `rail.css`, `hero.css`, `layouts.css`, `timeline*.css`, `graphs.css`, `claims.css`, `announce.css`, `food.css`, `show.css`, `tourney*.css`, `logo.css`, `lower-third.css`): delete the size rules the role rules replace, so no file grows. Import the sheet where `screen.css` is imported. Test: `modules/screen/test/player-type-scale.browser.test.ts` (new), plus the existing browser tests that assert sizes.

**Interfaces:** Consumes `TYPE_STEPS` and `layoutProblems` (Task 1). Produces the tokens `--lanstage-type-{meta,heading,row,band,title,number,display}` and the attribute `data-lanstage-step="<role>"`, which Task 3's fits set on a part to move it to another step.

- [ ] **Step 1: Write the failing test:** `no box text is off the scale` draws each of the guard's fixtures (the Dashboard's pool of 3, 4 and 8 widgets, Playing now in each shape, the coming hours, the graphs, the Pulse, Portrait) at 1920 × 1080, 2560 × 1440 and 1080 × 1920 in the default theme and in Synthwave's sheet, and expects `layoutProblems().filter((p) => p.check === "scale")` to be empty; `a theme's rem size on a heading has no effect` (a sheet in `@layer lanstage-theme` setting `__title` to `1.875rem` → the heading stays `4 × u`).
- [ ] **Step 2: Run** `npx vitest run test/player-type-scale.browser.test.ts`: FAIL (today's 2.8–18.2u sizes).
- [ ] **Step 3: Implement** the roles of Section 3 (the inventory's last column is the mapping).
- [ ] **Step 4: Run** it and the size-asserting browser tests (`player-box-fill`, `player-portrait-type`, `player-dashboard-hero`, `player-top-games`, `player-box-sparse`, `player-hero-items`, `player-timeline-*`, `player-venue-info`). Update expected sizes only where this plan changes them, and name each update in the PR. PASS. **Commit** `feat(screen): one type scale for every box (#1030)`.

### Task 3: every fit picks a step

**Files:** Modify `player/src/fit.ts`, `rows-fit.ts` (drop `SCALES`; keep `readable` for the floor), `rows-grow.ts` (D4), `box-grow.ts` (D5: no text growth; drop the file if nothing is left and its call in `screen.ts`), `timeline-fit.ts`, `overlay-room.ts` (`fitBand`). Tests: `player-rows-fit.browser.test.ts`, `player-box-sparse.browser.test.ts`, `player-portrait-type.browser.test.ts`, `player-timeline-fit.browser.test.ts`, and the announcements' fit test.

**Interfaces:** Consumes `data-lanstage-step` (Task 2). Produces `export const STEP_ORDER = ["display", "number", "title", "band", "row", "meta"] as const` in a new `player/src/type-steps.ts`, with `export function stepDown(part: HTMLElement, fits: () => boolean, from: Step, to: Step): Step`, which every fit uses.

- [ ] **Step 1: Write the failing tests:** `a long announcement in a Dashboard box steps number → title → row, never between` (the title's computed size is in `{8, 5.5, 4} × u`); `Playing now with 8 games keeps its rows at row size` (no `--lanstage-rows-scale`); `a list of two rows draws them at title, a lone row's count at number`; `a portrait Right now draws its counts at number (8u)`; `a band in a theme with a 64 px inset steps its text to row, not to 3.9u`.
- [ ] **Step 2: Run** them: FAIL.
- [ ] **Step 3: Implement** `stepDown` and use it in each fit.
- [ ] **Step 4: Run** them: PASS. **Commit** `feat(screen): fits pick a step of the type scale (#1030)`.

### Task 4: lists show 5 rows

**Files:** Modify `player/src/templates-games.ts` (Top games' window "last N h" beside the heading; `new` in the move column; `rising` not drawn), `games.css` (one-line rows, the bar under the name), `sparse-lists.css`, `dashboard.css` and `marks-room.ts` (D11), `rows-fit.ts` (D13, Standings and Voice rooms fold too; the run of show's rule kept). Test: `player-top-games.browser.test.ts`, `player-rows-fit.browser.test.ts`, `player-dashboard-hero.browser.test.ts`.

- [ ] **Step 1: Write the failing tests**, each at 1920 × 1080 and 2560 × 1440, default and Synthwave: `Top games with 12 games shows 5 games and Other games in the Dashboard box`; `Playing now with 8 games shows 5 and Other games in a box and in the Dashboard hero, at row size`; `Voice rooms with 6 rooms shows all 6`; `Standings with 8 teams shows 5 in a 4 × 5 box`; `a two-line name folds the fifth game, cuts nothing and leaves the turn marks clear` (Review focus 1).
- [ ] **Step 2: Run** them: FAIL (3, 4 and 5 rows today).
- [ ] **Step 3: Implement** D11–D13.
- [ ] **Step 4: Run** them: PASS. **Commit** `feat(screen): list boxes show 5 rows (#1030)`.

### Task 5: list moves and the check-ins' trend (compose)

**Files:** Create `modules/screen/src/compose/list-move.ts`. Modify `top-games.ts` (use it), `bot-live.ts` (Playing now's moves; Voice rooms' kept counts and moves), `stats.ts` (`checked_in_trend`, kept check-in counts), `contracts/screen.md` (Contracts above). Tests: `test/compose-list-move.test.ts` (new), `compose-top-games.test.ts`, `compose-bot-live.test.ts`, `compose-stats.test.ts`.

**Interfaces:** Produces `export function placeMove(place: number, before: number | undefined): { move: "up" | "down" | "flat"; moved?: number } | { tag: "new" }`, where `before === undefined` means the item is new, and `export function placesBefore<T>(counts: readonly T[], keys: (c: T) => Record<string, number>, nowMs: number): Map<string, number> | undefined`, the places in `trendOf`'s earlier window, `undefined` under 20 minutes of counts.

- [ ] **Step 1: Write the failing tests:** `placeMove(2, 4)` → `{ move: "up", moved: 2 }`; `placeMove(3, 2)` → `{ move: "down", moved: 1 }`; `placeMove(1, 1)` → `{ move: "flat" }`; `placeMove(5, undefined)` → `{ tag: "new" }`; Top games' existing move tests pass unchanged through the helper; `Playing now: a game from 3rd to 1st over 20 minutes of counts is up 2`; `Playing now under 20 minutes of counts has no move` (Review focus 4); `Voice rooms keep 25 minutes of counts and move the same way`; `checked_in_trend is up after 2 and 3 % more check-ins in 10 minutes, flat otherwise, absent under 20 minutes`.
- [ ] **Step 2: Run** `npx vitest run test/compose-list-move.test.ts test/compose-bot-live.test.ts test/compose-stats.test.ts test/compose-top-games.test.ts`: FAIL.
- [ ] **Step 3: Implement**, with screen.md's additions in the same commit.
- [ ] **Step 4: Run** them: PASS. **Commit** `feat(screen): lists show their moves, Right now its check-ins' trend (#1030)`.

### Task 6: the templates draw moves, the peak and the check-ins' arrow

**Files:** Modify `player/src/templates-games.ts` (`now_playing` and `voice_rooms` meta: the count and the move mark; Top games' peak as D15, in its own `lanstage-widget__peak` column drawn only in a box of 8 columns or more, via `markWide`), `player/src/templates.ts` (`stats`: `trend("checked_in_trend")` after the check-in count). Test: `player-top-games.browser.test.ts`, `player-pool-boxes.browser.test.ts`.

- [ ] **Step 1: Write the failing tests:** `Top games reads "peak: 4 players" and "peak: 1 player" in the Pulse hero, and no peak in a 4-column box`; `Playing now draws ▲2 for moved 2 and "new" for tag new, nothing for flat`; `Voice rooms likewise`; `Right now draws an up arrow after its check-ins when checked_in_trend is up`.
- [ ] **Step 2: Run** them: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** them: PASS. **Commit** `feat(screen): "peak: 4 players" and the move marks in every list (#1030)`.

### Task 7: the themes and the theming contract

**Files:** Modify `events/demo/themes/{synthwave,arcade,terminal,esports,level-up}/css/*.css` (drop `rem` sizes on platform classes; their own elements use the tokens), `contracts/theming.md` (D2, D10), `modules/theming` (the Studio's guard summary names `scale`), `modules/screen/test/stack/guard-expected.mjs` (drop the #1006 and #1023 entries the scale makes pass; add none). Test: the demo stack's guard group (`scripts/shots-local.sh --keep --shots …` with the guard; CI runs it), `modules/theming` tests for the summary.

- [ ] **Step 1: Write the failing test:** the Studio guard summary test expects a `scale` line for a draft whose `__title` is `1.875rem`. The guard run lists Synthwave's 2.3u heading at 2560 as a `scale` problem.
- [ ] **Step 2: Run** the theming test and the guard group: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** them: PASS; `scripts/check-module screen`, `scripts/check-module theming`, `scripts/check-naming`, `scripts/check-file-size`. **Commit** `feat(theming): themes keep their fonts, the screens keep the type scale (#1030)`.

### Task 8: screenshots and the PR

- [ ] Run `scripts/shots-local.sh --changed` and the guard; take the Dashboard at 1920 and 2560 in the default theme and Synthwave, beside this plan's after shots, for the PR's Screenshots section. Portrait and Pulse go there too (D5, D6, D14).
- [ ] The PR body lists every expected size a test changed (Task 2, Step 4) and C1–C5 as the PO answered them.

## Out of the plan

- Moves on Standings (`leaderboard`): the issue names games and voice; a `Follow-up:` line if wanted.
- Full-screen takeovers, overlays, the stage and Ambient (D7).
- The Studio's and hub's own type (pages, not screens).
- #1023's fixes (Top games' cut names, the Info text, the heading's look): they land first; this plan builds on them.
