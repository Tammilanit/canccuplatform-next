# Plan: issue #1496: one living layout whose shape follows what is going on

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans, task by task in this session (the dispatcher's flow; no subagents). Steps use checkbox (`- [ ]`) syntax. The lead accepted this plan on 2026-12-22 with seven decisions (the issue's "The lead's decisions on the plan"); they are written into this file and win over anything left in it. The build waits for #1486 and #1491.

**Goal:** One built-in layout, `living`, takes the place of choosing between Pulse and Dashboard. Its shape (One big, Busy, Six boxes, Quiet) follows what the server already knows. It changes calmly, at most once per the event's minimum time, and only at a turn's end. The crew can hold any shape and let go again.

**Architecture:** The shapes are built-in layouts: two exist (`pulse`, `dashboard`), two are new (`busy`, `quiet`), and each has a 9:16 variant. A pure rule (`compose/living.ts`) picks the shape the zone wants from the zone's facts. A small Postgres row per zone (`screen_zone_shapes`) keeps the shape playing, since when, and a change that is due. That row is what makes every container and every screen agree, also after a restart. The rule's choice resolves to a layout id before `placeZone` builds the regions, so the trade, the growth, waiting boxes, the hand-over, the pool's shares and parts all work as they do today, on the shape's own regions. The player gets one new behaviour: a box whose area changes moves calmly, and stands still at motion `none` or under reduced motion.

**Tech stack:** TypeScript (Node, Fastify), the player bundle (`modules/screen/player`), Postgres under RLS (one additive migration), vitest, Playwright browser tests and CI shots (`modules/screen/test/stack/`), admin's settings declarations (`modules/admin/declarations/screen.yaml`), Moments' spotlight (`modules/moments`).

**Spec:** [issue #1496](https://github.com/Tammilanit/canccuplatform-next/issues/1496): the product owner's decisions of 2026-12-22 (U2 A with the six-box note, U3 A, L2 A, U9 A, L8 A), the shapes table and the frames (`v-*.jpg`, drawn with the real player by `living.test.ts.txt`, as the issue names them), and the pack [docs/briefs/step-12-feeds-lan-display.md](../briefs/step-12-feeds-lan-display.md), "Where step 12 starts".

## What is there today (main at a1e9e746)
| Part | Built | Missing |
|---|---|---|
| Layouts | Six built-ins (`compose/layouts.ts`): `pulse` is the One big shape (hero 8×10, rail 4×6, venue rail 4×4) and `dashboard` is Six boxes (six of 4×5). `chooseLayout`: window, then scene, then zone, then `pulse`/`pulse_portrait` | Busy, Quiet and the 9:16 variants of Busy, Six and Quiet; a layout that chooses its own shape |
| What the server knows | The day's phase (`compose/motion.ts`: `quiet_hours`, `wind_down`, `doors`, `peak`, `build_up`); the scene (`quiet`, `layout`, `hero_off`); the hype (`level`, `phase`, `item`; else the tournament's phase); tonight's highlight; every pool widget's view-model and `empty` (`compose/pool.ts`, `compose/widgets.ts`); showcases (`compose/showcase.ts`, `zone-claims.ts` `isShowcase`) | A count of live widgets and a rule over them |
| Agreement | The composed record per zone in Valkey (`push/store.ts`) with `nextChangeAt` rebuilds; rotation anchored on the zone epoch, so the screens agree on turns | Memory across composes: when the shape last changed, and a change that is waiting for its turn |
| Big moments | Showcase growth (`grow_for_showcase`), `_full` and `_overlay` claims | — (kept) |
| Area changes on the screen | `placeRegions` (`player/src/overlay-room.ts`) sets `grid-area` straight away: a box that grows jumps | A calm move |
| Settings → Screens | The holds of #1184 and #1265; #1486 (PR #1489, open) moves the screen's times onto the page under plain group names | The shape's minimum time |
| Data widgets | `top_games` draws the leader's art at the box's right (`templates-games.ts`); `today_numbers` shows the online peak, photos and the online graph; the crew spotlight shows `standings`, `bracket`, `photo` and `message` (contracts/moments.md, The crew spotlight) | L8's cover behind the box; the hours played; U9's two new spotlight choices |

## The shapes
The boxes are the issue's table. The 16:9 shapes reuse the frames' region ids, so a box keeps its id, its turn and its settings when the shape changes. Header (`logo`, `clock`) and ticker are the same in every shape.

| Shape | 16:9 layout id | Regions (`column`, `row`, `columns`, `rows`) | 9:16 layout id | Regions on the 6 × 16 grid |
|---|---|---|---|---|
| One big | `pulse` (kept) | hero (1,2,8,10); rail (9,2,4,6); venue_rail (9,8,4,4) | `pulse_portrait` (kept) | hero (1,3,6,6); rail (1,9,6,3); right_now (1,12,6,2); venue_rail (1,14,6,2) |
| Busy | `busy` (new) | hero (1,2,8,6); rail (9,2,4,6); online (1,8,4,4); voice (5,8,4,4); top_games (9,8,4,4) | `busy_portrait` (new) | hero (1,3,6,5); rail (1,8,6,3); voice (1,11,6,3); right_now (1,14,6,2), as frame `v-side` |
| Six boxes | `dashboard` (kept) | today's six of 4×5 | `dashboard_portrait` (new) | hero (1,3,6,4); online (1,7,3,3); voice (4,7,3,3); top_games (1,10,3,3); right_now (4,10,3,3); rail (1,13,6,3) |
| Quiet | `quiet` (new) | hero (1,2,7,10); right_now (8,2,5,5); rail (8,7,5,5) | `quiet_portrait` (new) | hero (1,3,6,7); right_now (1,10,6,3); rail (1,13,6,3) |

Each box's own picks are those of the box with the same id today: the hero's idle rotation, the rail's `RAIL`, `online` the graphs, `voice` `voice_rooms`, `top_games` `top_games`, `right_now` `stats`, the venue rail `VENUE_RAIL`. The turn lengths are those of the same box in Pulse, Dashboard or Portrait, or the event's own turn times after #1486. Studio names them One big, Busy, Six boxes and Quiet, each with ", on its side" for 9:16. "Pulse", "Dashboard" and "Portrait" leave Studio's words; the ids stay, so themes, schedule windows, scenes and `regions_by_layout` that name them keep working. The geometry of the three new 9:16 shapes is the plan's proposal. The fit tests (Task 2) may move a boundary by one row where a box would cut. Any such move is listed under `Decisions made:` with the shot.

**Slides never disappear** (lead's decision 3). Today a slideshow plays in Pulse's hero, and an event with one becomes living by itself, so it keeps playing in every shape the rule can pick for it. A live slideshow counts as something that leads, so the rule never picks Six boxes for it (D1). In Busy's hero (1280 × 540) a slide plays whole, 16:9, at 960 × 540 or more: Task 3's fit test measures it there. If a slide cannot be shown whole and readable at that size, the rule picks One big instead of Busy while the slideshow is live (D1, line 5), and the build says which in `Decisions made:` with the shot.

## D1 · The rule that picks a shape
`wantedShape(input: LivingInput): { shape: Shape; why: Why; item: string | null }` in `compose/living.ts`, a pure function. `Shape` = `"big" | "busy" | "six" | "quiet"`. Its inputs are all composed today:
- `live`: the number of live pool widget types. A type counts when the zone's pool has it (`pool.exclude` left out) and its view-model is not `empty`. The five graphs count as one, and `agenda_timeline` counts with `agenda_now`, as the run of show draws the hours as its Hours page. It is the number of boxes the pool can fill with different widgets (Shares: each type to one box only).
- `phase` (the day's phase), `sceneQuiet` (`display.scene.quiet`), `hype` (`display.hype.phase`, else the tournament's phase hype, as the pool's weights read it), `hypeItem` (the hype's item title), `ceremony` (an agenda item of kind `ceremony` runs now), `tournament` (an item of kind `tournament` runs now: the day's phase `peak` without a ceremony), `slideshow` (the zone's slideshow is live), `highlightWithin2h` (tonight's highlight starts within 2 hours), `late` (the event's local time is 01:00–06:00, lead's decision 2), `current` (the shape playing now, for the margins).

The first line that holds wins:

| # | When | Shape | `why` | Example |
|---|---|---|---|---|
| 1 | `phase` is `quiet_hours` or `wind_down`, or the scene is quiet | Quiet | `quiet_hours` | 01:30, a Quiet hours item runs 01:00–09:00: hero with now playing, Right now, the run of show with breakfast (frame `v-quiet`) |
| 2 | `hype` is `live`, or `ceremony` | One big | `stands_out` (+ item) | 20:15, the Demo Game Cup final runs, hype `live` 0.8: hero with the hot game, rail, venue rail (frame `v-big`) |
| 3 | `late` and `hype` is `quiet` or unknown | Quiet | `late` | 02:10, nothing scheduled until breakfast, 7 widgets live |
| 4 | `live` ≥ 6, and `hype` is not `building` or `after`, and no highlight within 2 h, and neither `tournament` nor `slideshow` | Six boxes | `nothing_leads` | 19:10, 7 widgets live, the final is tomorrow (frame `v-six`) |
| 5 | `live` ≥ 5, unless `slideshow` and a slide cannot play whole in Busy's hero (The shapes) | Busy | `one_leads` (+ item, or none) | 21:40, hype `building` toward the 22:30 semis, 6 live (frame `v-busy`); 16:40, a tournament item runs 12:00–23:00 and no match is live, 6 live |
| 5b | `tournament` or `slideshow` (fewer than 5 live, or the slideshow case of line 5) | One big | `stands_out` (+ item) | 14:00, the long tournament between two matches, 4 live |
| 6 | `live` ≤ 2 | Quiet | `little_live` | Friday 10:00 before doors, only the clock and the run of show have something |
| 7 | otherwise (3–4 live) | One big | `everyday` | Doors open at 16:00, 4 widgets live: today's Pulse |

**A long tournament does not hold One big all evening** (lead's decision 1). A `tournament` item alone means "something leads", never "it stands out": Busy at 5+ live, else One big, and never Six boxes. Between two matches of a long tournament the screen goes to Busy, and back to One big when a match is live (hype `live`, line 2). Test: a tournament item 12:00–23:00 with three matches walks Busy → One big → Busy three times, each change after the minimum time. **Late is 01:00–06:00** (lead's decision 2): a LAN at 23:40 is in full swing and its shape follows what is live, and a Quiet hours item still wins at any time (line 1).

**Margins, so it does not flip back and forth.** The rule reads `current`:
- Six boxes stays while `live` ≥ 5. Busy stays while `live` ≥ 4. Leaving takes one widget fewer than entering.
- A widget that goes `empty` and comes back within a minute (a feed's hiccup) does not move the count. `live` counts a type as live for 60 s after its view last had content. The count reads the news marks' Valkey time per type (`compose/news.ts` already keeps per-type fingerprints), so every container counts the same.

**Persistence, the minimum time and the turn (D2) come on top.** A wanted shape that differs from the one playing must be wanted without a break for 2 minutes (`WANT_MS`, a constant, not a setting). The change also needs the event's minimum time (`shape_min_minutes`) since the last change. Only then is it *due*, and it lands at a turn's end (D2).

**Big moments take over at once** (L2 A, lead's decision 4): while the hero shows a match, a surging `hot_game` or a crew's moment (a claim placed in the hero) and the zone's `grow_for_showcase` is on (the default), a living zone draws One big at once, always. This is a takeover, not a change of shape: it never waits, never counts as the change for the minimum time, and hands back to the shape before it the moment the showcase ends. Showcases back to back are one takeover, with no hand-back between them. **New photos do not make the wall jump:** a new photo's pop takes over at most once per the minimum time (`shape_min_minutes`, counted from the last photo takeover, kept in the shape row as `photo_at`); every other pop, and `photo` `featured`, plays at the hero's size in the shape playing. With `grow_for_showcase: false` every showcase plays at the hero's size in the current shape, as the setting says today. `_full` and `_overlay` claims are unchanged.

## D2 · No change in the middle of a turn
A due change lands at **T**, the first end of the hero's turn that is no earlier than the end of the current turn of every box that leaves the shape, or whose widget would not fit its new area. Each such box whose turn ends before T keeps its widget until T. That is a longer turn, never a cut: compose gives the region an `order` of that one widget from D (the moment the change fell due) to T, a one-widget rotation the player already draws without a turn indicator. At T the new shape's state is sent. Boxes that stay keep their widget and their turn: their epoch anchor is unchanged, they move to their new area (D6), and they re-fit there. Boxes that join start their first turn at T. So no box's turn is cut, and the hall sees the shape change together with the hero's own turn. The wait is at most one box turn plus one hero turn (about 100 s with the defaults).

T is computed per orientation, since the boxes differ. The landscape and portrait screens of a zone may change shape a few seconds apart, and every screen of one orientation agrees. If the rule stops wanting the change before T, or a showcase starts, the pending change is dropped. Held boxes then turn to what the clock has them on, which is the player's existing rule for a box held past its dwell.

## D3 · How every screen and every replica agree, also after a restart
- **One row per zone, in Postgres:** `screen_zone_shapes` (`tenant_id`, `zone_key`, `epoch`, `shape`, `since`, `wanted`, `wanted_since`, `photo_at`, `pending` jsonb `{shape, at: {landscape, portrait}, holds}` or null), forced RLS like `screen_scenes`. Valkey can lose the composed record. The row survives a restart of every container, so a screen that reconnects gets the same shape and the same pending T. A row whose `epoch` is not the zone's (a zone removed and made again under the same key) counts as none.
- **Only the live compose writes it.** `composeZone` reads the row, runs the pure transition `nextShape(row, wanted, nowMs, turnEnds, minMs)` (`compose/shape-step.ts`), and writes the result with a compare-and-set on the row's old `since`, `wanted_since` and `pending`. A container that loses the race reads the winner's row and composes from it, so two containers composing the same zone at once give one shape and one T. Previews (Studio, Preview time, preview on a screen) read the row and write nothing. A preview with `at` shows the rule's shape at that time with no minimum time.
- **Rebuilds:** `nextChangeAt` gains `wanted_since + WANT_MS`, `since + min`, and each pending T, so the zone is composed again exactly when something can change. No new timer is added.
- **The fingerprint** takes the shape and the pending change, so every screen gets them in the same `state_version`.

## D4 · How it fits what exists
| What | In a living zone |
|---|---|
| `layout_id` | `living` is a new built-in id that names the rule, not a grid. `null` now means `living` (it meant `pulse`). Any other id holds that layout, as today |
| A schedule window's or a scene's layout | A hold for its time, as today (window over scene over zone). Either may name `living`, which makes a held zone living for that time. Back from a hold, the rule's shape plays at once: a change of layout was already happening, and its `since` starts then |
| Box settings per layout | `Zone.regions` of a living zone are its settings for every shape, applied by region id. Only `role`, `rotation`, `indicator`, `dwell_seconds`, `skip_empty` and `idle` are accepted there. `widgets`, `pin`, `area` and `hidden` in a living zone's `regions` are 400 `invalid_request`, because a box set by hand is a hold (U3). `regions_by_layout.<shape id>` keeps applying when that layout is held, never while living, so nothing stored is lost and nothing hand-set lands on a living shape. The `main` zone's `regions.hero.idle: next` so applies to every shape's hero |
| `hero_region` | Trades in every shape that has that region id. A shape without it trades nothing (the existing rule for an unknown id) |
| `grow_for_showcase` | On: a showcase draws One big (D1). Off: the showcase plays at the hero's size. Growth itself stays for held layouts |
| Waiting boxes and the hand-over | Unchanged, within the shape. The `live` count keeps the rule from choosing a shape whose boxes would wait, and the hand-over still covers a source that goes quiet between two changes |
| The pool's shares, weights, news and variety | Unchanged: the pool boxes are the shape's boxes |
| Theme layouts with a built-in's id | A theme's `pulse`, `dashboard`, `busy`, `quiet` or their `_portrait` ids replace that shape's grid, held or living, as the existing rule says. A theme layout with id `living` is dropped by `themeLayouts()`, so a theme can never hide the rule |
| Claims in a box that leaves | They take the next role of their chain or become `unplaced` and come back when the box does, as a paused box's claims do today; `screen.claims.changed` reports both moves |
| One shape per zone | Every screen of a zone in the same orientation draws the same shape. A mirror draws its target's |

## D5 · Which screens change over, and what a clone gets
- **By itself, with no data migration:** the migration adds `screen_zones.living_known boolean NOT NULL DEFAULT false`. A row with `false` is read through `changeOver(row)` (`zones-living.ts`). If `layout_id` is `null`, `pulse` or `dashboard` and its `regions` set no `widgets`, `pin`, `area` or `hidden` on any box, it reads as `living`. Otherwise it reads as `layout_id ?? "pulse"`, held, with its boxes as they are (U3 A: hand-set boxes are kept until the crew lets go). Every save writes the value read and `living_known: true`. This avoids an `UPDATE` backfill, which the migrator role (NOBYPASSRLS, forced RLS) could not run across events. Zones on Hero, Split, Ambient or a theme's layout are held already and stay so.
- **New zones** (`POST` without `layout_id`, and the `main` zone of a new event) are `living`.
- **Clone** (the contract's Clone with an event; Screen has no clone route on main yet, so this is the contract sentence whoever builds it follows): a zone is copied as `changeOver` reads it, with `living_known: true`. A living zone stays living and a held one stays held. The shape row is not copied, so the new event's first compose picks its shape by the rule, with no minimum time.

## D6 · The calm move
`player/src/shape-move.ts`: when a state changes regions' areas (a shape change, a takeover, a hand-back, and also today's growth and hand-over), the player measures every region box before it applies the new `grid-area` and animates from the old rect (FLIP). Boxes that stay move over the motion pack's crossfade time (about 1.2 s, `standard` rises, `broadcast` slides, `arcade` scales, as a turn's fade). Their content goes out, then comes in re-fitted at the new size, as a turn's cards do (#977), so text is never scaled. Boxes that leave fade out, and boxes that join fade in after the move. At motion `none` and under reduced motion nothing moves: the old and new boxes cross-fade in place over 400 ms, the rule "Never a hard cut" already gives a turn at `none`. The choreographer counts a shape change as one notable change and holds the other boxes' turns 3 s around it.

## D7 · Holding a shape, and why it plays
- **The hold:** `PUT /api/screen/zones/{zone_key}/hold` (right `screen.zones.write`, `revision`) with `layout_id`: a built-in or theme layout id to hold, or `null` to let go (`living`). It does the swap Studio's layout tabs do today: the old layout's `regions` go into `regions_by_layout` under its id (for a living zone, under `living`), and the new layout's come back. It is audited and emits `screen.zone.saved`. Studio's zone editor and the crew's remote both call it.
- **Studio's zone editor:** the layout picker starts with "Living (follows the evening)", then "Hold a shape": One big, Busy, Six boxes, Quiet, Hero, Split, Ambient and the theme's layouts. A held zone shows "Held on Busy · Let go". The box editor's shape tabs edit `regions_by_layout`. Editing `widgets`, `pin`, `area` or `hidden` on a living zone's tab asks "This holds the screen on Busy. Hold it?" and saves through the hold.
- **The crew's remote** (Live on a phone, mockup 13, `studio/live-quick.ts`): each zone row shows the shape and why, and a "Hold" menu with the same list and "Let go".
- **Why, in plain words:** the composed state gains `display.shape` (additive): `layout_id` (what plays), `living` (true unless held), `why`, `item` (the hype's item title or a showcase's title, else `null`), `since`, and `next` (`{layout_id, at}` while a change is pending, else `null`). Studio maps `why` to a few words: "Quiet hours", "Late and calm", "Little is live", "The everyday shape" (`everyday`, lead's decision 5), "A lot is live, nothing leads", "A lot is live · <item> leads", "<item> is on" (`stands_out`), "Big moment: <item>" (`showcase`), "Held by the crew", "The schedule holds it until 22:00" (`window`), "The scene <name> holds it" (`scene`), and "Changing to Six boxes at 21:42" while `next` is set.

## D8 · The data widgets (L8, U9)
- **Top games** (L8 A, the PO's Q2 of 2026-12-17): the leader's catalogue cover becomes the card's ground (`card_art` with the stage's veil, contracts/screen.md, Card backgrounds), from the games catalogue read `now_playing` already uses (`compose/games-read.ts`), keyed on the leader's `game_id`. A leader without a cover (a game Discord detected, `game_id` null) falls back to the theme's colours (D11). The art at the box's right goes, and the rows stay text only: rank, name, tag, hours, move.
- **Today in numbers** gains `hours_played`: the player-hours of the bot's games read (`games[].player_hours` plus `others_hours`), whole hours, with its `window_hours`. It is absent while that read has nothing or `window_defaulted`. The template draws "N hours played" as the box's first figure. The bot gives no 24-hour total, so the hours are the event's window, which the line says ("hours played this event") (Q4).
- **Spotlight** (U9 A): `POST /api/moments/spotlight` takes `show: top_games` and `show: today_numbers`, each a `spotlight` moment in the hero, bound and live as `standings` is (template `top_games` or `today_numbers`). Moments' spotlight page offers both. Screen fills a bound `today_numbers` claim at any day phase: the `wind_down` gate is the rotation's, not the claim's. While such a claim is placed, its sources are read (`state.ts` `used`).

## Contract and data changes (all additive; one breaking question checked)
- `contracts/screen.md`: Layouts and regions (the `living` id, the four new built-ins and their names, `null` = `living`), a new section "The living layout" (D1–D3, D5–D7), Box settings per layout (a living zone's `regions`), The hero role and the showcase (the takeover), Settings (`shape_min_minutes`, 1–60, default 10), Clone (D5), the Widgets rows of `top_games` and `today_numbers`, and Composed state (`display.shape`). The whole contract is searched for "Pulse", "Dashboard", "`null` counting as `pulse`" and "Portrait", and every sentence about them is updated in the same PR.
- `contracts/screen.openapi.yaml`: `PUT /zones/{zone_key}/hold`, `display.shape`, `hours_played`, and the new `layout_id` value.
- `contracts/moments.md`: the spotlight's two `show` values.
- Migration `023_zone_living.sql`: `screen_zones.living_known` and the table `screen_zone_shapes` with forced RLS and the app grant. It is additive.
- **Not breaking** (lead's decision 7): no field or endpoint is removed or renamed. `layout_id: null` meaning Living is the product owner's decision (U3 A), no field goes, and no other module reads it. The only consumers of zones are Studio and clone in this module, and both change in this PR.

## The lead's answers (2026-12-22)
| # | Question | Answer |
|---|---|---|
| Q1 | "No change in the middle of a box's turn": every box or only the hero? | Every box, as D2 does |
| Q2 | The thresholds | As in D1, with decisions 1–3 (the long tournament, late at 01:00–06:00, slides) |
| Q3 | The hub QR only in One big? | Yes, as drawn (decision 6). PR 2 carries a `Roadmap note:` in case the hall misses the QR in Busy, Six boxes or Quiet |
| Q4 | "Hours played" over the event's window | The event's window, worded as such |
| Q5 | A shape's own box settings only while that shape is held | Yes (D4) |

## The split: two PRs, one package (`1496-feat-screen-one-living`)
1. **PR 1, data widgets** (`Refs #1496`): D8 (Top games' cover, Today in numbers' hours, the two spotlight choices). Modules screen and moments. It shares no file with PR 2 except `contracts/screen.md` (other sections), so it can go first and is small. Shots: Top games and Today in numbers in Synthwave at 1920 × 1080, and the spotlight page on PC and phone.
2. **PR 2, the living layout** (`Closes #1496`): D1–D7. Modules screen and admin (the setting's declaration). It is one PR because a living screen without the calm move or the hold would be worse than today. About 3,000 to 4,500 changed lines with tests, well under the package limit. Shots: the five frames as built (One big, Busy, Six boxes, Quiet, and 9:16), same view and data as `living.test.ts.txt`, in Synthwave at 1920 × 1080 (1080 × 1920 for 9:16); Studio's zone editor and the remote on PC (1440) and phone (390); Settings → Screens.

Both wait for #1486 (the event's turn times, which D2 reads) and #1491 (Studio's "layout's own" turn).

## Global constraints
- Nothing event-specific: the demo event and `events/demo/` only. English. `lanstage` names.
- Files at about 400 lines at most: `compose/state.ts` (389) and `compose/build.ts` (398) get only call sites, and the logic goes in the new files below. No size exemption.
- Every new behaviour has a test that fails without it. No test is skipped or weakened.
- Additive contracts in the PR whose code uses them. Never `prettier` `contracts/*.md`.
- `scripts/check-module screen`, `admin`, `moments`; `scripts/check-naming`, `check-tenancy` (the new table's RLS), `check-file-size`; the screen browser tests and shots for the touched views before each push (`scripts/shots-local.sh --changed`).

## Review focus
1. A zone on Pulse or Dashboard whose boxes were set by hand stays held with its boxes, and the change-over never writes a row unless the zone is saved (zones-living test).
2. Two containers composing the same zone at the same moment produce one shape and one T (shape-store CAS test with two concurrent composes).
3. A restart, or a Valkey flush, during a pending change: the change lands at the stored T, and no second change comes within the minimum time (shape-step test from a stored row).
4. A theme that replaces `pulse` or `dashboard`, or ships a layout named `living`: living still works, and the theme's grid plays for its shape (layouts test).
5. A claim in a box that leaves at T moves along its chain and comes back (zone-claims test), and a box whose widget no longer fits its new area is held to T, not cut (shape-hold test).

## Tasks

### PR 1, data widgets

### Task 1: Top games' cover and Today in numbers' hours
**Files:** modify `modules/screen/src/compose/top-games.ts`, `compose/stats.ts` or `compose/content.ts` (where `today_numbers` is filled), `player/src/templates-games.ts`, `player/src/templates.ts` (Today in numbers' template), `player/src/games.css`; tests `modules/screen/test/compose-top-games.test.ts`, a new `test/compose-today-numbers.test.ts`, `test/player-top-games.browser.test.ts`; `contracts/screen.md` and `contracts/screen.openapi.yaml` (the two Widgets rows).
- [ ] Failing tests: `top_games` with a leader whose catalogue game has `cover_url` gets `card_art.url` equal to that cover; a leader with `game_id: null` gets no `card_art`; the drawn top-games rows contain no `img`; `today_numbers.hours_played` is the rounded sum of the games' `player_hours` and `others_hours`, absent with `window_defaulted`.
- [ ] Run them and see them fail; implement; run them and see them pass; commit `feat(screen): the top game's cover behind Top games, hours played in Today in numbers`.

### Task 2: Two more spotlight choices
**Files:** modify `modules/moments/src/routes.ts` (the spotlight route) and `modules/moments/src/pages.ts` (its page), `modules/screen/src/compose/claims.ts` (a bound `today_numbers` at any phase), `compose/state.ts` (one line: a placed bound claim's type joins `used`); tests in `modules/moments/test/` (spotlight) and `modules/screen/test/` (bound claim); `contracts/moments.md`.
- [ ] Failing tests: `POST /api/moments/spotlight` with `show: top_games` makes a `spotlight` moment with template `top_games`, bound; same for `today_numbers`; an unknown `show` is still 400. On Screen a bound `today_numbers` claim at phase `build_up` carries a non-empty view when counts exist.
- [ ] Fail, implement, pass; page shots PC and phone; commit `feat(moments): Top games and Today in numbers in the crew spotlight`; open PR 1.

### PR 2, the living layout

### Task 3: The shapes as layouts
**Files:** create `modules/screen/src/compose/layouts-living.ts` (the four new built-ins, `LIVING = "living"`, `SHAPES: Record<Shape, {landscape: string; portrait: string}>`); modify `compose/layouts.ts` (spread them into `BUILT_IN_LAYOUTS`, the new names, `themeLayouts` drops `living`, `chooseLayout` takes `shapeId?: string` for `living`); test `test/compose-layouts.test.ts`, and the fit and guard tests that walk every built-in (they then walk the new ones too).
- [ ] Failing tests: a slide plays whole, 16:9, at 960 × 540 or more in Busy's hero (or the build records that it cannot, and line 5's slideshow case picks One big); each new layout's areas exactly as the plan's table; `chooseLayout({zoneLayoutId: "living", shapeId: "busy"})` is `busy`; with `portrait` and `busy` it is `busy_portrait`; a theme layout `busy` replaces the built-in; a theme layout `living` is dropped; `null` with no shape falls back to `pulse`/`pulse_portrait` as today (the shape always comes from Task 5 in a living zone).
- [ ] Fail, implement, pass; run the fit browser tests over every demo theme (nothing cut in any shape); commit.

### Task 4: The rule
**Files:** create `modules/screen/src/compose/living.ts` (`Shape`, `Why`, `LivingInput`, `wantedShape`, `liveCount(facts, pool, exclude, liveUntil)`); test `test/compose-living.test.ts`.
- [ ] Failing tests: one per line of D1's table, with the table's example as input, on 16:9 and 9:16 (the rule is the same; the test asserts the resolved layout ids `quiet`/`quiet_portrait` and so on); a running tournament item with 6 or 7 live is Busy, never Six boxes, and with 4 live One big; a ceremony is One big; 23:40 with 7 live and no hype is not Quiet, 01:30 is; a live slideshow is never Six boxes; the margins (Six at 6, stays at 5, leaves at 4; Busy stays at 4, leaves at 3); graphs count as one; `agenda_timeline` counts with `agenda_now`; an excluded type does not count; a type empty for under 60 s still counts.
- [ ] Fail, implement, pass; commit.

### Task 5: Memory, timing and holds
**Files:** create `migrations/023_zone_living.sql`, `src/compose/shape-step.ts` (`nextShape(row: ShapeRow | null, wanted: Wanted, nowMs: number, turns: TurnEnds, minMs: number): { row: ShapeRow; draw: Shape; holds: Record<Orientation, Record<string, number>>; changeAt: number | null }`), `src/compose/shape-store.ts` (`readShape(c, zoneKey, epoch)`, `writeShape(c, old, next): boolean`), `src/compose/shape-hold.ts` (`turnEndsOf(views, zoneKey, nowMs)`, `applyHolds(view, holds, nowMs)`), `src/compose/shape.ts` (`shapeFor(...)`: reads, steps, writes, retries once on a lost CAS); modify `compose/zone-claims.ts` (`placeZone`: a living zone with a showcase and `grow` builds One big) and `compose/state.ts` (call `shapeFor`, add its times to `nextChangeAt`, its result to the fingerprint and `display.shape`); add `shape_min_minutes` to `modules/admin/declarations/screen.yaml` with its admin test; tests `test/compose-shape-step.test.ts`, `test/compose-shape-hold.test.ts`, `test/compose-shape-store.test.ts` (the throwaway Postgres), `test/compose-living-zone.test.ts`.
- [ ] Failing tests: a tournament item 12:00–23:00 with three matches walks Busy → One big → Busy around each match; a zone with a live slideshow plays it in every shape the rule picks for it (One big, Busy or Quiet, with the slide whole); a match, a hot game and a crew's moment take over at once every time; a second new photo within the minimum time plays at the hero's size and does not take over; two showcases back to back are one takeover; no row → the wanted shape at once; a new wanted shape changes nothing before 2 min of wanting or before `shape_min_minutes` (10 by default, 3 when set) since the last change; once due, `changeAt` is the hero's first turn end not before every leaving box's turn end, and each leaving box is held on its widget until then; boxes that stay keep `cycle_started_at`; a showcase draws One big at once, does not move `since`, and hands back; `grow_for_showcase: false` stays in the shape; a stored pending row after a "restart" (fresh deps, same Postgres) lands at the same T; two concurrent `shapeFor` calls write once and agree; a preview writes nothing; each shape is reached by its own situation in a whole `composeZone` on both orientations; a zone with a new epoch ignores the old row.
- [ ] Fail, implement, pass; `scripts/check-tenancy`; commit; push.

### Task 6: Change-over, the hold and clone
**Files:** create `src/zones-living.ts` (`changeOver(row)`, `livingRegionsError(regions)`); modify `src/zones.ts` (read through `changeOver`, write `living_known`, `null`/`living` checks, the hold route), `src/zone-input.ts`; tests `test/zones-living.test.ts` and the zone routes test. Clone: the contract sentence only (D5).
- [ ] Failing tests: an old row on `null`, `pulse` or `dashboard` with no hand-set box reads `living`; with an `area`, a `pin` or `widgets` on a box it reads `pulse` or `dashboard`, held, its `regions` unchanged; reading writes nothing; a `PUT` of a living zone with `widgets` in `regions` is 400 naming the box; `PUT /hold` with `busy` moves the living settings to `regions_by_layout.living` and back on `null`; 409 on a stale `revision`; audited and `screen.zone.saved`; `POST` without `layout_id` is `living`.
- [ ] Fail, implement, pass; commit.

### Task 7: The calm move
**Files:** create `modules/screen/player/src/shape-move.ts` (`moveRegions(root, before: Map<string, DOMRect>, level, reduced)`), `player/src/shape-move.css`; modify `player/src/overlay-room.ts` (`placeRegions` measures before and calls it) and the choreographer in `player/src/pacing.ts`; tests `player/test/shape-move.test.ts` and a browser test `test/shape-move.browser.test.ts`.
- [ ] Failing tests: a box whose area changes gets a transform from its old rect that ends at none within the motion pack's time; a leaving box fades out and a joining one fades in after the move; at `none` and with `prefers-reduced-motion` no box has a transform at any frame, only opacity; content is re-fitted at the new size (no `scale` on text); a shape change holds other turns 3 s.
- [ ] Fail, implement, pass; commit.

### Task 8: Studio and the remote
**Files:** modify `src/studio/zone-views.ts`, `src/studio/layout-views.ts`, `src/studio/zone-live.ts` (the shape and why from `display.shape`), `src/studio/live-quick.ts` (the remote's hold), `src/studio/layout-messages.ts` (the words of D7); tests in `test/studio-*.test.ts` for each view.
- [ ] Failing tests: the picker lists Living first and the seven shapes to hold; a held zone shows "Held on …" and "Let go"; the summary says the shape and the why for each `why`; editing a box on a living zone asks to hold; the remote's menu holds and lets go through `PUT /hold`.
- [ ] Fail, implement, pass; shots PC 1440 and phone 390; commit.

### Task 9: Contract, shots, finish
**Files:** `contracts/screen.md`, `contracts/screen.openapi.yaml` (D1–D7, searched whole); the screens shot list in `modules/screen/test/stack/` (five views from `living.test.ts.txt`'s data: big, busy, six, quiet, side); `modules/screen/README.md` if it lists the layouts.
- [ ] The five shots render with nothing cut in every demo theme (`scripts/shots-local.sh --shots <the five>`); `scripts/check-module screen` and `admin`, `check-naming`, `check-tenancy`, `check-file-size` pass; commit; open PR 2 with the shots next to the frames.

## Out of scope
New widgets. The marks (package 5). The Live data list (package 6). Portrait variants of Hero, Split and Ambient: they stay 16:9 only, as today.
