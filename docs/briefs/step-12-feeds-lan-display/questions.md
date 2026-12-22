# Step 12 question bank

Every open question the research for [the step 12 brief](../step-12-feeds-lan-display.md) found, grouped by theme, each with its options and a recommendation, for the product owner's brainstorming session (#168). IDs are stable, so the session can answer "D4: A" and the mockups can point here.

The themes: **U** who uses it and how · **L** look and feel · **D** data and integrations · **E** edge cases and failure · **O** operations and scale · **P** plan and scope.

## Answered (2026-12-22)
The product owner answered every question on 2026-12-22 (#1499). Each question now ends with an **Answered** line; the options and recommendations above it stay as written, for the record. The decisions and the packages are in [the brief's plan](../step-12-feeds-lan-display.md#plan).
- **There is no LAN display.** "LAN display is whatever is displayed on the screen": Pulse and Dashboard become one living layout that changes its shape with what is going on, and "I want it to have all possibilities, including the current Dashboard look that has six boxes". So the LAN board of U1, U2, U3, L1 and L2 is replaced by the living screen, and drawings [04](04-a-saturday.svg) and [05](05-lan-board.svg) are replaced by the plan's frames.
- **Asked anew** for the living screen, with new options, each recorded under its question: U2 (its shapes), U3 (which screens change over), L2 (how often the shape changes); and in plainer words, after main had moved: U4, U5, U8, L6 and P2.
- **The answers:** P2 A, U2 A with the note above, L2 A, U3 A, U4 A, L6 B, U8 A, U5 C; E3 B and E4 B (against the pack's A, as main and [0034](../../decisions/0034-names-are-public.md) already do); every other question as recommended, or settled by main.

## Refreshed against main
Refreshed against main at 105e2eb31f4c3abf05959e4f7879b2eaea4c7294 (2026-12-19, #1308). Each question now ends with a *Refresh* line where main, or a decision recorded since the pack ([0033](../../decisions/0033-nothing-migrated-only-the-token-moves.md), [0034](../../decisions/0034-names-are-public.md)), touched it; a question main did not touch is unchanged. The options and recommendations are kept as written, for the record.
- **Answered (29),** by main or by 0033/0034: L3, L4, L5, L7, L9, L10, L12, D1, D2, D3, D4, D5, D6, D7, D8, D11, D13, D14, E3, E4, E5, E6, E9, E10, E11, E13, O1, O5, P6.
- **Answered in part (15),** with the part still open named: U4, U7, U8, L6, L8, D9, D10, D15, E2, E7, E8, O2, O6, O8, P4.
- **Still open (23):** U1, U2, U3, U5, U6, U9, U10, L1, L2, L11, D12, E1, E12, E14, O3, O4, O7, P1, P2, P3, P5, P7, P8.
- **New (1):** [D16](#d16-who-builds-the-bots-names-read), who builds the bot's names read: main has the screens and the games hub page waiting on it.

**Decide first** (refreshed): P1 (the direction), U2 (what "the LAN display" is now), U4's open part and D16 (names on the screen, and who builds the read), D12 (the finals cards), P2 (the issue set), P3 (the exit criterion). D4, D7 and P6, first in the original list, are answered.

*Original list:* **Decide first** (they change the most): P1 (the direction), U2 (what "the LAN display" is now), P6 (pizza leaves step 12), D4 and D7 (where the history lives, and the legacy import), U4 (names on the screen), D12 (the finals cards), P2 (the issue set), P3 (the exit criterion).

**Already decided, so not asked again:** the screen is push-driven, composed of widgets placed by layouts as data, with Moments at the peaks ([0022](../../decisions/0022-product-vision.md)); no embedded pages and no frame protocol ([0010](../../decisions/0010-scope.md)); the ticker is manual ([0018](../../decisions/0018-ticker-manual.md)); the bus carries presence as counts only, names are read from the bot's API by callers allowed to see them ([bot.md](../../../contracts/bot.md#who-plays-what)); raw presence data is deleted 30 days after the event is archived and other personal data anonymised after 12 months ([0027](../../decisions/0027-product-decisions-2026-11-07-08.md)); check-in is never mandatory (0027); the energy levels change the look, never the pace, and a box shows at most 4 rows (design amendments 1 and 2); grids scale with their content (amendment 3); the statistics widgets ship with "Collecting…" until the history exists (design Q16). *Refresh (#1308):* main has moved three of these: lists show 5 rows, and a Full box as many as it holds (#1030, #917); a young graph waits rather than saying "Collecting…" on a screen (E3); and [0034](../../decisions/0034-names-are-public.md) makes nicks public, so a list may name everyone it lists.

A question marked **contract** needs a contract change if the recommendation is taken. Every such change here is additive, so it ships in the package whose code uses it ([0029](../../decisions/0029-additive-contracts-ship-with-consumers.md)). None of the recommendations breaks a contract.

## U · Who uses it and how

### U1. Whom is the live data on the screens for?
- **A.** The people in the hall. Everything on a screen is what the hub shows a guest (one source, two surfaces); crew information (a feed is down, a box is empty and why) goes to the organiser's pages, never onto a screen.
- **B.** The hall and the crew: a small "feeds" corner on the screen for the crew.
- **Recommendation: A.** A screen is read by hundreds at 20 m; a crew corner is noise to them and tells a passer-by that something is broken. The crew gets Live data in Screen studio ([mockup 09](09-live-data.svg)).
- **Answered (2026-12-22, #1499):** **A**, as recommended, with the living screen in place of the LAN board: the hall sees only guest information; the crew's part is on the organiser's pages (package 6's Live data list).

### U2. What is "the LAN display page" now?
The legacy LAN display was one 1,800-line page, embedded in an iframe by the signage player, with views picked by URL (stats, hot game, tournament, finals, announce, polls). The roadmap says "the LAN display page comes last".
- **A.** A **built-in layout, the LAN board** (with a portrait twin): six data boxes and the alive chips, played by paired screens like any layout; a theme restyles it and an organiser changes its boxes ([mockup 05](05-lan-board.svg)). Its old views become widgets and Moments' takeovers, most of which exist already.
- **B.** A separate page beside Pulse that ports the legacy views one by one (direction B).
- **C.** A public web page at a link, for any browser or a stream PC, outside pairing.
- **Recommendation: A.** One renderer, one look, one rule set; B builds a second product, and C lets anyone show the event's live data without a paired device (see P7 for C as a later idea).
- **Asked anew (2026-12-22):** *One living screen: are these the right shapes?* There is no LAN display and no choice between Pulse and Dashboard any more. One layout takes their place and changes its shape with the evening. The pictures are made with today's real boxes; only the shapes are new.
  - **A.** These three: one big thing with two boxes beside it, one wide box with four around it when a lot is going on, and three calm boxes late at night.
  - **B.** The same, but six equal boxes when a lot is going on, like the Dashboard today.
  - **C.** Only the first two; at night the screen keeps its evening shape.
  - **Recommendation: A.** There is always one thing to look at first, also on a busy evening. Hero, Split and Ambient stay as shapes the crew can choose, and a TV on its side follows the same rules.
- **Answered (2026-12-22, #1499):** **A, with the product owner's note:** "I want it to have all possibilities, including the current Dashboard look that has six boxes." So the living layout has four shapes: one big thing with two boxes beside it, busy (one wide box with four around it), **six equal boxes** (today's Dashboard, B's shape, when a lot is live and nothing leads) and quiet; a TV on its side follows the same rules; Hero, Split and Ambient stay shapes the crew can hold. There is no LAN display or LAN board: "LAN display is whatever is displayed on the screen". Package 4 (#1496); [the plan](../step-12-feeds-lan-display.md#plan).

### U3. What do the screens show when nothing is scheduled, and at night?
In the legacy, the signage player fell back to the LAN display whenever nothing was scheduled.
- **A.** Pulse stays the default; a **night scene preset** (Moments' scenes can set a zone's layout) switches chosen zones to the LAN board from a set hour, off by default; quiet hours still win ([mockup 04](04-a-saturday.svg)).
- **B.** The LAN board becomes the default layout of every zone between agenda items.
- **C.** No switching: each zone keeps the layout it was given.
- **Recommendation: A.** Pulse with live boxes is already the "nothing scheduled" screen; the night board is a choice, and scenes already do layouts.
- *Refresh (#1308):* **Still open.** Main: a scene can already switch a zone's layout at an hour (`contracts/moments.md:111-112`); no preset does.
- **Asked anew (2026-12-22):** *Which screens become living screens?* The crew can always hold one shape on a screen, or set its boxes by hand.
  - **A.** Every screen that is on Pulse or Dashboard today, by itself. A screen whose boxes somebody set by hand keeps them until the crew lets go.
  - **B.** Only new screens; the organiser switches the old ones over.
  - **C.** Every screen, also those with boxes set by hand.
  - **Recommendation: A.** It works without anybody touching a setting, and no one's own work disappears.
- **Answered (2026-12-22, #1499):** **A.** Every screen on Pulse or Dashboard becomes a living screen by itself; a screen whose boxes somebody set by hand keeps them until the crew lets go. Package 4 (#1496).

### U4. Whose names may a screen show?
- **A.** Tournament players and results (event-wide `public` events, as today), food holders as step 5 set; **now playing names only where a zone opts in** (the contract's `props.show_names`, off by default); **never** who is in a voice room, and never play-time leaders by name.
- **B.** As A, plus "most hours today" by name (the design's `player_spotlight`) for people who consented in the hub.
- **C.** Counts only on screens, tournament included.
- **Recommendation: A.** B needs a consent flow the App track has not planned (a Roadmap note); C would empty the tournament boxes the players want to see.
- *Refresh (#1308):* **Answered in part** by [0034](../../decisions/0034-names-are-public.md): nicks are public and privacy never keeps one off a screen, so "never who is in a voice room" and "never play-time leaders by name" no longer follow from privacy, and the consent flow B needed is gone. Still open: whether a zone shows Playing now's names by default or only by opt-in (the screen contract still says a zone opts in, `contracts/screen.md:140`; `props.show_names` is read today only for `hot_game`, `modules/screen/src/compose/widgets.ts:350`), and whether voice rooms or a leaders list name people. The bot gives no names yet ([D16](#d16-who-builds-the-bots-names-read)).
- **Asked anew (2026-12-22):** *Names on Playing now: shown by default?* You settled that Discord nicks are public, and the approved Dashboard drawing already shows names under each game. The screens cannot show them yet, because the bot only sends counts.
  - **A.** Yes, on by default: a few nicks and "+3" under each game, for everyone playing. A screen can switch them off. Voice rooms stay as counts.
  - **B.** As A, and voice rooms name who is in them too.
  - **C.** Off until the organiser turns names on for a screen.
  - **Recommendation: A.** Seeing your own nick on the big screen is the fun of it. Voice rooms change all the time and their names already say what they are, so nicks there add little.
- **Answered (2026-12-22, #1499):** **A.** Playing now names everyone playing by their nick, on by default (a few nicks and "+3" under each game); a screen can switch them off. Voice rooms stay counts. Package 2 (#1494) builds the bot's reads ([D16](#d16-who-builds-the-bots-names-read)).

### U5. What does the organiser get for the feeds?
- **A.** Nothing new: an empty box just stays empty.
- **B.** **Screen studio → Live data:** one card per feed with its state in words (live, collecting, waiting, not used), its last update, which boxes use it, and a link to where it is fixed; a "Boxes showing nothing" panel with the reason for each, and a short log ([mockup 09](09-live-data.svg)).
- **C.** B plus per-feed switches to hide a feed from every screen.
- **Recommendation: B.** Before doors the crew's one question is "why is that box empty?"; B answers it without the Health page. Hiding a feed is already a box's or a widget's setting (C adds a second switch for the same thing).
- *Refresh (#1308):* **Still open.** Main: the zone editor's pool rows say "Nothing now" with one reason per widget (`modules/screen/src/studio/pool-messages.ts:46-69`, #936).
- **Asked anew (2026-12-22):** *How does the organiser learn why a box is empty?* Today each widget in a screen's settings says "Nothing now" with a short reason. There is no one place for all screens. The drawing shows a page of nine cards and two panels.
  - **A.** Nothing new; the reasons in each screen's settings are enough.
  - **B.** The Live data page as drawn: nine cards, a panel and a log.
  - **C.** A short Live data list in Screen studio: problems first ("Top games: collecting, 50 min to go"), one line each with a link to the fix, and everything that works folded into one line. I draw it first.
  - **Recommendation: C.** Before doors the crew has one question, "why is that box empty?". A short list answers it on a phone; nine cards that mostly say "Live" do not.
- **Answered (2026-12-22, #1499):** **C.** A short Live data list in Screen studio: problems first, one line each in plain words with a link to the fix, everything that works folded into one line; drawn first, then built. Not the nine-card page of drawing 09. Package 6 (#1498).

### U6. What do venue staff get?
- **A.** The LAN board on a lobby or café TV, paired like any screen; nothing else.
- **B.** A staff view with feed health.
- **Recommendation: A.** Venue staff need a lively TV, not tools; the crew has Live data.
- **Answered (2026-12-22, #1499):** **A**, as recommended. Venue staff get a screen like any other and nothing to run.

### U7. Does the hub show the new widgets too?
`GET /api/screen/now` serves the hub what a zone shows, for a list of widget types.
- **A.** Add the new counts-only types (`top_games`, `voice_rooms`, `tournament_progress`) to that list. **Contract** (additive).
- **B.** Leave the hub to the App track's own pages.
- **Recommendation: A.** One source, two surfaces: the hub's "on screen now" never disagrees with the hall. `now_playing` names stay members-only as today.
- *Refresh (#1308):* **Answered in part.** `tournament_progress` is in the hub's types (`modules/screen/src/compose/now-view.ts:13-26`, #948); `top_games`, `voice_rooms` and `activity_graph` are not. Still open for those.
- **Answered (2026-12-22, #1499):** **A**, as recommended. The hub's "on screen now" also shows Top games, Voice rooms and the graph. Tournament progress is there already.

### U8. Milestones: which, and who sets them?
Moments' storyboards have a `milestone` trigger (a count crosses a value, or a new peak) for arrival check-ins, members online and photos; Record crowd (preset 14, off by default) uses it.
- **A.** Add the counts step 12 brings: **in voice**, **hours played tonight**, and **players of one game**. Values are automatic round numbers (100, 200, 250, 500, 1,000…) plus "new peak"; an organiser may switch each count off.
- **B.** The organiser types a list of values per count.
- **Recommendation: A.** Round numbers are what people cheer; a list is work nobody does before an event. **Contract:** additive counts on the `milestone` trigger ([mockup 08](08-alive-milestones-finals.svg)).
- *Refresh (#1308):* **Answered in part.** Screen's own `milestone` card counts members online and hours played, against fixed lists of round numbers (50 … 2,000 online; 100 … 100,000 hours), each mark once per event (`modules/screen/src/compose/milestones.ts:17-18`, `contracts/screen.md:513-514`, #933), full screen first (#1184). Moments' story `milestone` trigger, apart from the card, counts check-ins, online and photos (`contracts/moments.md:226`). Still open: in voice and one game's players, and an organiser's switch per count.
- **Asked anew (2026-12-22):** *More milestones to celebrate?* A full-screen milestone plays today for members online and for hours played, at round numbers.
  - **A.** Add two: people in voice, and players in one game ("20 of us in Demo Racer"). Each kind gets its own switch.
  - **B.** Add only people in voice.
  - **C.** Keep the two we have, and add the switches.
  - **Recommendation: A.** One game filling up is the moment a LAN cheers for. Each number plays once per event, so it stays special.
- **Answered (2026-12-22, #1499):** **A.** Two more milestones, people in voice and players in one game, each kind (today's two included) with its own switch; each number plays once per event. Package 5 (#1497).

### U9. May the crew put a data widget in the spotlight?
The crew spotlight (Moments) already shows a leaderboard, a bracket or a photo.
- **A.** Add `top_games` and `today_numbers` to what a spotlight may show. **Contract** (additive).
- **B.** No.
- **Recommendation: A.** "Look how much we played tonight" is a crew moment; the spotlight's rules stay as they are.
- **Answered (2026-12-22, #1499):** **A**, as recommended. The crew can put Top games and Today in numbers in the spotlight.

### U10. Records across a series?
- **A.** Within the event only in step 12 (a new peak of this event).
- **B.** Compare with the last event of the series ("a record for this LAN").
- **Recommendation: A.** B needs the history of earlier events, which archiving and the 30-day rule delete; it belongs with the event report (backlog, N7) as a Roadmap note.
- **Answered (2026-12-22, #1499):** **A**, as recommended. Records count within this event only. A record across events goes on the ideas list.

## L · Look and feel

### L1. The LAN board's look?
- **A.** The Pulse look: the same widgets and theme, denser boxes ([mockup 05](05-lan-board.svg)).
- **B.** A broadcast scoreboard look of its own (direction B's sheet).
- **Recommendation: A.** A theme already restyles everything; a second look doubles the theme work and the screenshots.
- **Answered (2026-12-22, #1499):** **A**, as recommended, with the living screen in place of the LAN board: it uses the event's theme and the Pulse widgets, like everything else on the screens. Drawing 05 is replaced by the plan's frames.

### L2. How many boxes on the LAN board?
- **A.** Six (3 × 2), with the alive chips in the header, like the Dashboard after amendment 2; the portrait twin stacks five.
- **B.** Eight smaller boxes, closer to the legacy stats view.
- **Recommendation: A.** Amendment 2 asked for more air on the six-box dashboard; eight boxes would break it.
- **Asked anew (2026-12-22):** *How often may the screen change its shape?* A big moment (a hot game, a called match, a milestone) takes over at once, as it does today. This is about the calmer changes, for example when voice rooms fill up and the screen could show more boxes.
  - **A.** Only when a box changes turn anyway, and at most once in 10 minutes. The organiser can change the 10 minutes.
  - **B.** As soon as something changes.
  - **C.** Only at set times: day, evening and night.
  - **Recommendation: A.** The screen lives, but nobody loses the line they were reading. B would make the hall restless, and C is a timetable, not a living screen.
- **Answered (2026-12-22, #1499):** **A.** The shape changes only when a box changes turn anyway, and at most once in 10 minutes; the 10 minutes is a setting. A big moment still takes over at once. Package 4 (#1496).

### L3. Top games: which windows?
- **A.** One widget, `top_games`, with a `window` setting: **now** (players this minute), **tonight** (since the event day turned at 06:00), **96 h** (the legacy's), **whole event**; tonight's is the default on the LAN board, now on Pulse.
- **B.** Two widgets: now and 96 h, as the legacy.
- **Recommendation: A.** One widget, one template; tonight matches how a LAN night is lived, and 96 h stays for the legacy feel. **Contract:** the widget and its view-model (additive).
- *Refresh (#1308):* **Answered by main.** One widget with the event's window: `top_games` counts player-hours over the bot's `stats_window_hours` (96 h by default, settable) or since a reset the organiser sets at the doors (`contracts/screen.md:103`, `contracts/bot.md:207-210`, #917). "Now" is Playing now's job; a per-box window was not built.
- **Answered (2026-12-22, #1499):** Built on main. One Top games box that counts the hours played, over a time the organiser sets.

### L4. The activity graph: which metrics and windows?
Built: `online` and `in_voice` over 24 hours.
- **A.** Add the metric **games** (players by hour, each bar in the colour of that hour's top game) and the window **whole event** (an area); "hour by day" later ([mockup 06](06-data-widgets.svg)).
- **B.** As A with hour by day now.
- **C.** Keep it as built.
- **Recommendation: A.** The two the design drew first; hour by day is a nice-to-have for a four-day event. **Contract:** additive `metric` and `window` values.
- *Refresh (#1308):* **Answered by main.** As B: `activity_graph` has the metrics `online`, `in_voice`, `messages` and `games`, the windows 24 h, whole event or 1–168 h, and the types bars, area and hour by day (`modules/screen/src/compose/activity.ts:14-54`, #987).
- **Answered (2026-12-22, #1499):** Built on main. The graph shows online, voice, chat or games, for 24 hours, the whole event or hour by day. See [drawing 06](06-data-widgets.svg).

### L5. Arrows on the new widgets?
- **A.** As widgets.md: `top_games` rank moves ▲n or ▼n against an hour ago, held 60 s, "new" for a first entry; `voice_rooms` and `now_playing` counts get the 10-minute arrow.
- **B.** No arrows on the new widgets.
- **Recommendation: A.** The design's rules exist; Screen computes them as it computes today's.
- *Refresh (#1308):* **Answered by main.** As A: moves on `now_playing` and `voice_rooms` against the 10 minutes before (`modules/screen/src/compose/bot-live.ts:246-256`, `contracts/screen.md:137`, #1030); `top_games` moves since each game's last place, with `new` and `rising` (`modules/screen/src/compose/top-games.ts:58-60`, #1108).
- **Answered (2026-12-22, #1499):** Built on main. Trend arrows are on Playing now, Voice rooms and Top games.

### L6. The legacy alive chrome: chips, pulse strip, cover wash?
- **A.** Keep the **chips** (HOT, VOICE, SPIKE), drawn on the box they describe and in the LAN board's header; drop the pulse strip (the countdown's chip and Moments do its job) and the cover wash (the stage's art layer does it) ([mockup 08](08-alive-milestones-finals.svg)).
- **B.** Port the strip as well.
- **Recommendation: A.** Chips are the part people read; the strip repeated what Pulse now says elsewhere.
- *Refresh (#1308):* **Answered in part.** HOT is built as Playing now's row mark with its rise and the hot game box (`modules/screen/src/compose/hot-game.ts:138`, #1265). No pulse strip or cover wash is on main; the stage's art layer is (`contracts/screen.md:436`). Still open: VOICE and SPIKE, seeded only as sound cues (`modules/moments/src/cues/catalog.ts:178-179`).
- **Asked anew (2026-12-22):** *Marks for a busy voice room and a sudden rush?* A game that takes off already gets HOT. The old display had two more marks, VOICE and SPIKE.
  - **A.** Add both with the old words: VOICE and SPIKE.
  - **B.** Add both in plain words: BUSY on a voice room with 5 or more people, and "+12 in 10 min" on Right now when 5 or more come online.
  - **C.** Keep only HOT.
  - **Recommendation: B.** The marks make the numbers feel alive, but nobody in the hall knows what SPIKE means. The limits are settings, and each mark can be switched off. At most one mark in a box.
- **Answered (2026-12-22, #1499):** **B.** BUSY on a voice room with 5 or more people, and "+12 in 10 min" on Right now when 5 or more come online in 10 minutes; never the words VOICE or SPIKE. The limits are settings, each mark can be switched off, at most one mark in a box. Package 5 (#1497).

### L7. Milestones at each energy level?
Amendment 1: calm has no celebrations; lively has milestones; party milestones, confetti and reactions.
- **A.** At calm a milestone only rolls the number and frames its box; at lively the story plays (a sweep, no sound by default); at party with confetti and its cue ([mockup 08](08-alive-milestones-finals.svg)).
- **B.** Milestones are off at calm altogether.
- **Recommendation: A.** The number still changes at calm; only the celebration follows the level.
- *Refresh (#1308):* **Answered by main.** As A: a milestone takes the full screen first (`milestone_full_seconds`, #1184), then its card follows the energy level: framed with the number rising in at calm, a sweep at lively, a ring burst at party (`contracts/screen.md:514`, `modules/screen/player/src/pops.css`).
- **Answered (2026-12-22, #1499):** Built on main. Milestones take the full screen first, then follow the energy level. See [drawing 08](08-alive-milestones-finals.svg).

### L8. Game art on the cards?
- **A.** The catalogue's cover as a banner on each top-games row and under the card's veil for the leader; the stage's blurred layer as built.
- **B.** No art on rows.
- **Recommendation: A**, falling back to the theme's colours when a game has no cover (D11).
- *Refresh (#1308):* **Answered in part.** As A for Playing now and the hot game: the catalogue's art, generated art where a game has none (`modules/screen/src/compose/hot-game.ts:131-150`, `modules/screen/player/src/game-art.ts`, #1265, #1299). `top_games` rows carry none: `modules/screen/src/compose/stage.ts:106` looks for a cover its view never sets, a gap to close.
- **Answered (2026-12-22, #1499):** **A**, as recommended. Playing now and the hot game have art. Top games gets its art in package 4.

### L9. The tournament on Pulse?
- **A.** The hero counts down to the next session with its game's art, `teams_left` (or players) and the "starts in" chip; standings in the rail; Moments' match called and champion as built ([mockup 07](07-tournament.svg)).
- **B.** A permanent tournament box in Pulse's rail during a tournament.
- **Recommendation: A.** The Director and Moments already give the tournament its moments; a fixed box would push out Right now or food.
- *Refresh (#1308):* **Answered by main.** In its window the tournament owns the screen, the hero included, from last call to the champion (`contracts/screen.md:298-317`, #948, #1089); between sessions the hero's countdown is the agenda's, and its `game` and `teams_left` are never set (`modules/screen/src/compose/widgets.ts:196-212`): a gap to close, not a question.
- **Answered (2026-12-22, #1499):** Built on main. The tournament owns the big box in its window. Package 3 adds the next game's art and the teams left to the countdown. See [drawing 07](07-tournament.svg).

### L10. The tournament's matches: a bracket tree or a list of heats?
The tournament (step 7) plays sessions of heats and scores points; elimination brackets are the Finals module's.
- **A.** `bracket` draws a session's matches as a list of heats with their state and top results ([mockup 07](07-tournament.svg)); the tree waits for the Finals track.
- **B.** A bracket tree now.
- **Recommendation: A.** It is the shape the tournament has; the design map already says the bracket family is planned with the Games system.
- *Refresh (#1308):* **Answered by main.** `bracket` draws a list of matches (`modules/screen/player/src/templates.ts:185-204`); the hero's live page draws a bracket's rounds as columns with the final apart (`modules/screen/src/compose/tourney-phase.ts:47-72`). Elimination brackets came to the tournament itself (single and double, at most 8 sides: `contracts/tournament.md:45`; [0030](../../decisions/0030-finals-integrated-one-tourney-core.md)).
- **Answered (2026-12-22, #1499):** Built on main. Heats show as a list and knockout rounds as a bracket. See [drawing 07](07-tournament.svg).

### L11. The finals cards' look?
- **A.** Cards in the theme's look, as drawn: season open with capacity and a QR, starts now, champions ([mockup 08](08-alive-milestones-finals.svg)).
- **B.** The legacy cards' look.
- **Recommendation: A**, built where D12 puts them.
- **Answered (2026-12-22, #1499):** **A**, as recommended. In the theme's look, but the drawn cards are redrawn with the Finals step: small text in an empty box. See [drawing 08](08-alive-milestones-finals.svg).

### L12. Sound for the feeds?
- **A.** Only through Moments: milestones play their story's cue within the budget; the feeds themselves never play anything.
- **B.** A cue per chip.
- **Recommendation: A.** One sound engine with one budget (step 4); a chip that rang would be a flood.
- *Refresh (#1308):* **Answered by main.** As A: sound only through Moments (`contracts/screen.md:295-296`); the milestone's full screen plays none of its own.
- **Answered (2026-12-22, #1499):** Built on main. Only big moments make a sound, within the sound limits.

## D · Data and integrations

### D1. How does Screen get the bot's data?
- **A.** As today's contract: counts by event (`bot.presence.counted`), names and voice by module reads, history by a module read.
- **B.** Everything by events, names included.
- **Recommendation: A.** The bus carries no names (already decided); B breaks it.
- *Refresh (#1308):* **Answered by main.** As A (`modules/screen/src/push/hub-events.ts:61-76`, `modules/screen/src/compose/bot-live.ts`).
- **Answered (2026-12-22, #1499):** Built on main. The screens listen to the bot's counts and read the rest from it.

### D2. Now playing's source?
`now_playing` shows `empty` until the bot contract gives Screen a module path.
- **A.** The bot adds `GET /internal/bot/presence/playing` (a module identity, the same answer as the members' read), and Screen reads it on `bot.presence.counted`, at most every 30 s. **Contract** (additive, bot).
- **B.** Screen reads the public path with a crew right.
- **Recommendation: A.** Module reads are the platform's pattern (agenda, notify, tenants); a device never holds a right.
- *Refresh (#1308):* **Answered by main.** As A: `GET /internal/bot/presence/playing` (`modules/bot/src/lanstage_bot/presence_paths.py:115-148`), read at most every 30 s and again after a count (`modules/screen/src/compose/bot-live.ts:16-22`). It is counts only until the bot names players ([D16](#d16-who-builds-the-bots-names-read)).
- **Answered (2026-12-22, #1499):** Built on main. Playing now reads the bot directly. Names come with package 2.

### D3. Voice rooms' source?
`voice_rooms` has no source and no view-model.
- **A.** An additive `voice_rooms` on `bot.presence.counted`: the busiest public rooms, each with its name and count (no members). **Contract** (additive, bot and screen).
- **B.** A module read of the bot's voice API, counts only.
- **Recommendation: A.** Counts only, public channels only, once a minute with the rest: no new read path. Room names are what every guild member already sees.
- *Refresh (#1308):* **Answered by main.** Otherwise: an event of its own, `bot.voice.counted`, with `GET /internal/bot/presence/voice` as the catch-up read; public rooms, counts only (`modules/screen/src/compose/bot-live.ts:176-200`, `contracts/bot.md:235`, #857).
- **Answered (2026-12-22, #1499):** Built on main. Public voice rooms only, as counts.

### D4. Where does the statistics history live?
- **A.** In the bot module, per tenant: the samples and hourly aggregates that #122 builds (step 6), with a read API for Screen; Screen keeps only its 24 hours of counts in Valkey.
- **B.** Screen keeps a long history itself from the events it receives.
- **C.** A separate statistics module.
- **Recommendation: A.** Presence data has one owner with one retention rule; Screen stays free of personal data.
- *Refresh (#1308):* **Answered by main.** As A: in the bot (`bot_counts_minute`, `bot_counts_hour`, `bot_activity_hour`: `modules/bot/migrations/005_counts.sql`); Screen keeps 24 h of counts in Valkey (`modules/screen/src/compose/stats.ts:72-75`).
- **Answered (2026-12-22, #1499):** Built on main. The bot keeps the history.

### D5. The history read: which shape?
- **A.** Two module reads, counts and hours only, never names: `GET /internal/bot/stats/series?metric=online|in_voice|playing&window=24h|event&step=hour` (each hour's average and peak, and its top game) and `GET /internal/bot/stats/top-games?window=now|tonight|96h|event` (each game's player-hours, its rank an hour ago, first seen). Screen caches each per event for a minute. **Contract** (additive, bot).
- **B.** One read that returns the legacy's folded blob.
- **Recommendation: A.** The widgets ask for exactly these; the blob was a D1 workaround the inventory says to drop. `today_numbers` takes its hours played from the second read.
- *Refresh (#1308):* **Answered by main.** Otherwise: `GET /api/bot/stats?hours=` and `GET /internal/bot/stats/games` with `previous_rank` (`contracts/bot.md:207-210, 236`, #917).
- **Answered (2026-12-22, #1499):** Built on main. The bot answers for the graph and for the hours played.

### D6. How are games ranked?
- **A.** "Now" by players this minute; every other window by player-hours (the legacy's 96 h measure).
- **B.** By peak players.
- **Recommendation: A.** Player-hours rewards what was really played; peaks reward a lobby that filled once.
- *Refresh (#1308):* **Answered by main.** As A: player-hours, the peak shown beside it (`modules/bot/src/lanstage_bot/play_time.py`, #917).
- **Answered (2026-12-22, #1499):** Built on main. Games are ranked by hours played.

### D7. The legacy history import (#389)

> **Dropped by [ADR 0033](../../decisions/0033-nothing-migrated-only-the-token-moves.md)** (2026-12-09, #1071): nothing is migrated, and #389's history import is closed.

The legacy event site keeps the bot's raw snapshots for only 15 minutes; what lasts is one folded blob (24 hours hourly, 4 days daily, top games over 96 h). The bot keeps its own 96 h only in memory.
- **A.** Import that blob, and whatever snapshots exist at the time, into the event's tenant once, as part of the legacy bot data migration that step 6 builds and step 15 runs (#125). #389 then keeps the ongoing read API and its rules.
- **B.** #389 as written: a separate one-time import in step 12.
- **C.** No import: the history starts with the platform's own bot.
- **Recommendation: A.** One migration, tested on a copy, run once at the switch; a second importer for the same data doubles the risk. The blob gives the first night's graphs; after that the platform's own bot fills them. **Out of step 12** if taken (see P2).
- *Refresh (#1308):* **Answered** by [0033](../../decisions/0033-nothing-migrated-only-the-token-moves.md), as C (see the note above).
- **Answered (2026-12-22, #1499):** Dropped by [0033](../../decisions/0033-nothing-migrated-only-the-token-moves.md): nothing is imported from the old system.

### D8. The tournament feed: events only, or a catch-up read?
- **A.** Events keep the boxes live; a module read (`GET /internal/tournament/now`: the running and next sessions, their matches, the leaderboard's top 10) fills a zone after a restart or a new zone. **Contract** (additive, tournament).
- **B.** Events only, replayed from the stream.
- **Recommendation: A.** No box waits for the next event (E6); a stream replay depends on retention.
- *Refresh (#1308):* **Answered by main.** As A, at another path: `GET /internal/tournament/screen` (`contracts/tournament.md:80-121`), read at every build of a zone, not only on catch-up (`modules/screen/src/compose/tourney.ts:75-81`, #948).
- **Answered (2026-12-22, #1499):** Built on main. A screen that starts late gets the tournament's current state at once.

### D9. Several tournaments at once: which one does a box show?
- **A.** By default the tournament of the zone's current or next session; a box may pin one (`props.tournament_id`).
- **B.** Always one chosen per zone.
- **Recommendation: A.** Most events run one; the pin covers the rest.
- *Refresh (#1308):* **Answered in part.** One event-wide answer: the phase that matters most wins, then the earliest start (`contracts/tournament.md:95`, `modules/tournament/src/screen-phase.ts:140-147`); `leaderboard` follows the chosen session's tournament (`modules/tournament/src/screen-feed.ts:322-347`). Still open: a box's pin (`props.tournament_id` is nowhere in Screen).
- **Answered (2026-12-22, #1499):** **A**, as recommended. The most important tournament shows by itself. Package 3 lets a box be tied to one tournament.

### D10. Tournament progress and teams left
`teams_left` is in the Pulse hero's contract but the tournament gives no count, and there is no progress field.
- **A.** Additive on the Session: `matches_finished` and, where the format has eliminations, `teams_left`; Screen's `tournament_progress` draws heats done and live ([mockup 06](06-data-widgets.svg)). **Contract** (additive, tournament and screen).
- **B.** Leave both out.
- **Recommendation: A**, if step 7's plan agrees; else the widget waits.
- *Refresh (#1308):* **Answered in part.** A locked bracket's `progress` has `matches_done`, `matches_total` and `teams_left`, drawn by `tournament_progress` (`contracts/screen.md:109`, `modules/tournament/src/screen-feed.ts:231-249`, #948). Still open: progress for a session of heats, which gets none.
- **Answered (2026-12-22, #1499):** **A**, as recommended. Built for knockout brackets. Package 3 adds it for heats. See [drawing 06](06-data-widgets.svg).

### D11. Covers
- **A.** The games catalogue's `cover_url`; Screen's server blurs once and caches (as the design set); no cover means the theme's colours.
- **B.** Screen looks covers up itself (the legacy chain).
- **Recommendation: A.** The games module owns covers and their cache; one lookup chain.
- *Refresh (#1308):* **Answered by main.** As A: the catalogue's `cover_url` and art order (`contracts/games.md:23-24, 71-80`, #1295); Screen blurs once and keeps it 30 days (`modules/screen/src/stage/art.ts:86-91`); generated art where there is none (#1088, #1265).
- **Answered (2026-12-22, #1499):** Built on main. Covers come from the games catalogue; a game without one gets generated art.

### D12. The finals cards: which step builds them?
The `finals.*` events do not exist yet; the Finals track writes the finals contract.
- **A.** The Finals track builds them with its events: Moments' takeovers and Screen's widget, against the drawn cards ([mockup 08](08-alive-milestones-finals.svg)). A `Roadmap note:` moves them out of step 12.
- **B.** Step 12 builds them against a stub, before the events exist.
- **Recommendation: A.** A consumer before its emitter is guesswork; the track's PR ships the events and the cards together (0029).
- *Refresh (#1308):* **Still open.** Main: Finals is now step 9 (`docs/roadmap.md`, #1279); `finalist_cards` and the champion phase are fed by the tournament (#948).
- **Answered (2026-12-22, #1499):** **A**, as recommended. The Finals step builds its own cards, together with the events that feed them. See [drawing 08](08-alive-milestones-finals.svg).

### D13. Pizza on the screen
Step 5's plan has its own issue, "food on the screens and in alerts", which feeds `food_status`.
- **A.** Nothing left for step 12: the LAN board only places the food box.
- **B.** Step 12 reworks the food box.
- **Recommendation: A** (see P6).
- *Refresh (#1308):* **Answered by main.** As A: `food_status` is live (#678), with the full-screen "Pizza is here" and an "arrived" card (#1184, #1238).
- **Answered (2026-12-22, #1499):** Built on main. Food is live on the screens.

### D14. Who computes a milestone?
- **A.** Moments, from the counts it already consumes and the history read (hours played), as its `milestone` trigger does today.
- **B.** The bot emits milestone events.
- **Recommendation: A.** One place decides what is worth celebrating, and it is the one that owns the sound budget.
- *Refresh (#1308):* **Answered by main.** Otherwise: Screen computes its milestone card from the counts and the bot's player-hours, and stores each mark reached (`modules/screen/src/compose/milestones.ts`, `modules/screen/migrations/022_screen_milestones.sql`, `contracts/screen.md:513-514`); Moments' story trigger computes its own (`contracts/moments.md:226`). Neither the bot nor Games emits milestones.
- **Answered (2026-12-22, #1499):** Built on main. The screen works out its own milestones and shows each number once.

### D15. The chips: computed where?
- **A.** Screen computes HOT, VOICE and SPIKE from the counts and the event's thresholds, with the arrows' hold rule.
- **B.** The games module's surge decides HOT; Screen the rest.
- **Recommendation: B for HOT, A for the others.** A game is HOT exactly while Games has a surge running (one truth for the hero, Moments and the chip); VOICE and SPIKE have no other owner. Games' `surge_threshold` already defaults to the legacy's 4.
- *Refresh (#1308):* **Answered in part.** As B for HOT: a game is HOT while Games has a surge on (`GET /internal/games/surges/live`; `surge_threshold` 4, `contracts/games.md:130`; #1294, #1265). Still open: VOICE and SPIKE.
- **Answered (2026-12-22, #1499):** **B**, as recommended. HOT follows the games module already. The two new marks are worked out by the screen.

### D16. Who builds the bot's names read?
*New in the refresh (#1308), because main raised it.* Playing now's names wait for the bot to name players (#122's link 2b): its internal read is counts only (`modules/bot/src/lanstage_bot/presence_paths.py:6`), and the public `GET /api/bot/presence/playing` the bot contract names (`contracts/bot.md:223-229`) has no route, though the games hub page already calls it (`modules/games/src/person.ts:132`, #1297).
- **A.** Step 12 builds it: names on the bot's members' read and its module read, and Screen draws them where U4 puts them. No new contract: both paths are in bot.md.
- **B.** A bot follow-up before step 12, outside it; step 12 only draws names once they come.
- **Recommendation: A.** The screens and the games hub page are its only users, and step 12 is where names reach a screen; the read and its first screen consumer then ship and are tested together (0029).
- **Answered (2026-12-22, #1499):** **A**, as recommended. Package 2 builds it: the bot sends nicks, and the screens and the hub's game pages show them.

## E · Edge cases and failure

### E1. The bot is slow or gone
- **A.** After 2 minutes without a count the values stay, dimmed with "as of"; after 15 minutes the box hides and its region closes up; Live data says why ([mockup 11](11-edge-states.svg)).
- **B.** Show "Bot offline" on the screen.
- **Recommendation: A.** Honest and calm; the hall never reads a technical message.
- *Refresh (#1308):* **Still open.** Main: no "as of"; a late bot's boxes go empty after 3–5 minutes and a box of only statistics hands its space over (`modules/screen/src/compose/stats.ts:193-200`, `bot-live.ts:22`, `waiting.ts`).
- **Answered (2026-12-22, #1499):** **A**, as recommended. After 2 minutes without news the numbers dim and say "as of 19:40". After 15 minutes the box hides. The hall never reads an error. See [drawing 11](11-edge-states.svg).

### E2. No Discord server bound, or the feed's flag off
- **A.** The bot answers `available: false`; the widget is empty and skipped in its box's rotation; Live data says "Bind a Discord server".
- **B.** Show "not available".
- **Recommendation: A.**
- *Refresh (#1308):* **Answered in part.** As A: the bot answers `available: false` for playing and voice, and the widget is empty and skipped (`modules/bot/src/lanstage_bot/presence_paths.py:47-67`, `modules/screen/src/compose/bot-live.ts:194, 289`); a box of only statistics hands its space over (`modules/screen/src/compose/waiting.ts`). Still open: Live data's message (U5).
- **Answered (2026-12-22, #1499):** **A**, as recommended. The box is skipped already. Package 6 tells the organiser to connect a Discord server.

### E3. Less than 3 hours of history
- **A.** "Collecting…" with how far it is, on the LAN board and in a box that has nothing else; skipped in Pulse's rotations ([mockup 06](06-data-widgets.svg)).
- **B.** Hidden until ready.
- **Recommendation: A**, as design Q16 decided.
- *Refresh (#1308):* **Answered by main.** As B: under 3 hours the graph is empty (`GRAPH_MIN_HOURS`, `modules/screen/src/compose/activity.ts:31, 240`) and its box waits; "Collecting…" shows only in Studio's preview (`activity.ts:76-80`).
- **Answered (2026-12-22, #1499):** **B** (the pack recommended A): a graph with under 3 hours of data waits instead of showing, as main does. Nothing to build.

### E4. Privacy at a small event
Counts exclude the presence opt-out already. At a small event, "Pixel Arena · 1" next to a person at their desk names them.
- **A.** On screens, a game or room with fewer than 2 players folds into "Other games"; a setting per event (default 2) ([mockup 11](11-edge-states.svg)).
- **B.** No minimum.
- **Recommendation: A.** Privacy by default costs one line.
- *Refresh (#1308):* **Answered** by [0034](../../decisions/0034-names-are-public.md), as B: privacy never decides a design and nobody leaves a count, so no minimum and no opt-out from the counts. Rows a box cannot hold still fold into "Other games" (`contracts/screen.md:139`). [Mockup 11](11-edge-states.svg), panels 4 and 5, is redrawn.
- **Answered (2026-12-22, #1499):** **B** (the pack recommended A): no minimum; everyone counts and a game with one player keeps its row ([0034](../../decisions/0034-names-are-public.md)). Nothing to build.

### E5. Duplicate or out-of-order events
- **A.** Event ids deduplicate; versions (`leaderboard_version`, `revision`, `counted_at`) decide which is newer; an older one is dropped.
- **Recommendation: A.**
- *Refresh (#1308):* **Answered by main.** Screen keeps no event state: each event triggers a fresh read, and an unchanged build keeps the zone's version (`modules/screen/src/push/device-state.ts:63-82`); Moments keeps the newest `leaderboard_version` (`modules/moments/src/sources.ts:44-58`).
- **Answered (2026-12-22, #1499):** Built on main. Late or repeated news never overwrites newer numbers.

### E6. A restart or a new zone
- **A.** Every feed has a catch-up read (counts from Screen's Valkey, names and history by module reads, the tournament's read, D8), so no box waits for the next event.
- **Recommendation: A.**
- *Refresh (#1308):* **Answered by main.** As A: the tournament's read at every build, the bot's reads, counts from Valkey (`modules/screen/src/compose/tourney.ts:75-81`, `bot-live.ts`, `stats.ts`).
- **Answered (2026-12-22, #1499):** Built on main. A restarted screen is up to date at once.

### E7. A result is corrected
- **A.** The standings update quietly: rows slide, "corrected" for 60 s, no sound, no story played again.
- **B.** Play the result moment again.
- **Recommendation: A.**
- *Refresh (#1308):* **Answered in part.** A correction updates the standings quietly through the read, with no mark. But it emits `tournament.leaderboard.changed` (`modules/tournament/src/corrections.ts:181-189`), and Moments' `standings` rule shows the leaderboard again for 120 s (`modules/moments/src/rules.ts:82-96`): main does part of B. Still open: the mark, and whether a correction may replay the standings.
- **Answered (2026-12-22, #1499):** **A**, as recommended. Package 3: a corrected result updates quietly with a small "corrected" mark. Today it shows the standings again as if it were new.

### E8. A session cancelled or postponed
- **A.** The next box strikes it through for a minute, then shows the next session; the countdown follows the agenda; Moments ends its claims (built).
- **Recommendation: A.**
- *Refresh (#1308):* **Answered in part.** A cancelled session drops out of the tournament's read (`modules/tournament/src/screen-feed.ts:267`), the agenda's rows show only scheduled items (`modules/screen/src/compose/agenda-rows.ts:21`), and a cancelled session awards no points (#1252). Still open: the strike-through for a minute.
- **Answered (2026-12-22, #1499):** **A**, as recommended. Package 3: a cancelled session is struck through for a minute, then the next one shows.

### E9. A tournament without a game in the catalogue
- **A.** The hero uses the session's game name with the theme's colours; no art.
- **Recommendation: A.**
- *Refresh (#1308):* **Answered by main.** An off-catalogue game's art is found and copied to the event's files (`contracts/tournament.md:47-48`, #1039); with none, generated art (`modules/screen/player/src/game-art.ts`). A catalogue game's `art_url` is null in the tournament's read (`contracts/screen.md:135`), so its phase shows generated art, not its cover: a gap to close.
- **Answered (2026-12-22, #1499):** Built on main. A game outside the catalogue gets found or generated art.

### E10. The screen loses its uplink
- **A.** As built: clocks run on, live numbers freeze with "as of", food and check-in hide; the new widgets follow the same rule.
- **Recommendation: A.**
- *Refresh (#1308):* **Answered by main.** As built ([screen.md](../../../contracts/screen.md#offline-theming-and-the-pinned-bundle)).
- **Answered (2026-12-22, #1499):** Built on main. Without internet the clocks go on and live numbers stop honestly.

### E11. Activities that match no game
- **A.** As the contract: unmatched activities are one "Other games" row (free text never reaches a screen); hidden games never appear.
- **Recommendation: A.**
- *Refresh (#1308):* **Answered by main.** Otherwise: unmatched activities are dropped, not folded (`contracts/bot.md:202, 207`, #1262); ignored and merged games are left out (`modules/screen/src/compose/hot-game.ts:141`).
- **Answered (2026-12-22, #1499):** Built on main. Things that are not games never reach a screen.

### E12. A very large event
- **A.** Rows stay at 4 a box (amendment 2); the reads are cached per event (O2); now playing reads the top games only.
- **Recommendation: A.** The load harness (backlog) proves it later.
- **Answered (2026-12-22, #1499):** **A**, as recommended. Long lists fold into "+6 more games", so a big event still fits.

### E13. An archived event
- **A.** Feeds stop; Live data shows the event as archived; nothing is read or stored.
- **Recommendation: A.**
- *Refresh (#1308):* **Answered by main.** As A: the player shows the archived frame and the tick skips the event (`modules/screen/player/src/player.ts:236-238`, `modules/screen/src/tick/run.ts:175-176`); Moments starts nothing (`modules/moments/src/consumer.ts:102, 115`).
- **Answered (2026-12-22, #1499):** Built on main. An archived event's screens stop.

### E14. A Discord outage looks like an empty hall
- **A.** While the bot's client is not `ready`, its counts are not trusted: no zero is shown, no SPIKE and no new peak fire, and the history skips the gap; counts are trusted again after two good intervals ([mockup 11](11-edge-states.svg)).
- **B.** Show what comes in.
- **Recommendation: A.** A reconnect is not 200 people arriving at once.
- *Refresh (#1308):* **Still open.** Main: no trust guard: the bot's minute tick does not check the client is ready (`modules/bot/src/lanstage_bot/feeds.py:136-153`).
- **Answered (2026-12-22, #1499):** **A**, as recommended. Package 1: when Discord is down, no zero, no false rush and no false record is shown. See [drawing 11](11-edge-states.svg).

## O · Operations and scale

### O1. How often may a screen change?
- **A.** At most one push a second per zone (feeds coalesced), and the choreographer's pace on the screen as built.
- **Recommendation: A.**
- *Refresh (#1308):* **Answered by main.** Otherwise: builds are coalesced for 100 ms per container (`modules/screen/src/push/hub.ts:17`), and the player's choreographer allows one notable change every 3 s per screen (`modules/screen/player/src/pacing.ts:12`).
- **Answered (2026-12-22, #1499):** Built on main. News is gathered up, and a screen makes one notable change every few seconds.

### O2. Load on the reads
- **A.** History reads cached per event for a minute; now playing at most every 30 s; the tournament's read only on catch-up.
- **Recommendation: A.**
- *Refresh (#1308):* **Answered in part.** The bot's playing and voice reads at most every 30 s per event (`modules/screen/src/compose/bot-live.ts`), the top games read at most once a minute for milestones (`contracts/screen.md:514`), but the tournament's read at every build of every zone, kept 30 s only when a read fails (`modules/screen/src/compose/sources-tourney.ts:9`). Still open: whether that read needs a cache (E12).
- **Answered (2026-12-22, #1499):** **A**, as recommended. Built for the bot's data. Package 1 checks if the tournament's needs the same.

### O3. Data for demos, CI and setup
- **A.** A **demo feed**: a script on the demo stack that publishes fixture bot, tournament, games and pizza events on the demo tenant, so screenshots and the gate show live boxes without Discord; and **"Preview with sample data"** in Screen studio, so an organiser sees a data box before the bot runs ([mockup 10](10-box-settings-and-layouts.svg)).
- **B.** Only the demo feed.
- **Recommendation: A.** The legacy had demo overlays (D6) for the same reason; sample data is drawn with a "Sample" mark and never reaches a real screen.
- *Refresh (#1308):* **Still open.** Main: only games has a recorded feed (`events/demo/games-feed.json`, #1294); shots of live boxes hand in their view-models.
- **Answered (2026-12-22, #1499):** **A**, as recommended. Package 1 adds a pretend evening of live data for tests and demos. Package 6 adds a preview with sample data. See [drawing 10](10-box-settings-and-layouts.svg).

### O4. Watching the feeds
- **A.** Live data (U5), and each consumer's lag in Screen's `/health` checks.
- **Recommendation: A.**
- *Refresh (#1308):* **Still open.** Main: Screen's `/health` checks Valkey, Postgres, files and render only (`modules/screen/src/app.ts:167-207`).
- **Answered (2026-12-22, #1499):** **A**, as recommended. The Health page also shows when a screen's data runs late.

### O5. What Screen keeps
- **A.** As today: counts for 24 hours in Valkey, names only in the composed state for 60 seconds, nothing in Postgres; the history is the bot's.
- **Recommendation: A.**
- *Refresh (#1308):* **Answered by main.** As A, plus the milestone marks reached in Postgres (`modules/screen/migrations/022_screen_milestones.sql`).
- **Answered (2026-12-22, #1499):** Built on main. The screens keep one day of counts and no names.

### O6. Order against the other steps and tracks
- **A.** Step 12 starts after steps 6 and 7 merge (its feeds' emitters); the Games-dependent parts (HOT from surges, covers) are wired against the games contract and light up when the module is on; the finals cards go to the Finals track (D12).
- **B.** Wait for the Games and Finals tracks too.
- **Recommendation: A.** The exit criterion needs the bot and the tournament, not the tracks.
- *Refresh (#1308):* **Answered in part.** The Games side is built (step 8: #1292, #1294, #1299). The order of the steps is the roadmap's (#1307).
- **Answered (2026-12-22, #1499):** **A**, as recommended. What this step waited for is built. The Finals cards go with Finals.

### O7. Where do the thresholds live?
- **A.** Per event, in Screen's settings with the legacy defaults (VOICE 5 people, SPIKE 5 in 10 minutes, rows under 2 folded); HOT follows the games module's `surge_threshold`, which already defaults to the legacy's 4 players (D15); a box may switch its chip off ([mockup 10](10-box-settings-and-layouts.svg)).
- **B.** Fixed in code.
- **Recommendation: A.** The legacy had them as URL parameters for a reason.
- *Refresh (#1308):* **Still open.** Main: HOT follows Games' `surge_threshold` (4); Screen's settings have no chip thresholds (`contracts/screen.md:528`).
- **Answered (2026-12-22, #1499):** **A**, as recommended. The limits for the marks are the organiser's settings, with the old values as defaults. See [drawing 10](10-box-settings-and-layouts.svg).

### O8. Feature flags
- **A.** Each feed follows its module's flag: no tournament flag, no tournament boxes (skipped), and Live data says "not used".
- **Recommendation: A.**
- *Refresh (#1308):* **Answered in part.** `pizza.enabled` off hides food (`modules/screen/src/compose/state.ts:176`); `tournament.enabled` off stops the tournament read (`modules/screen/src/compose/tourney.ts:79`); the bot's flags empty its answers. Screen does not check `games.enabled`, and Moments does not read `tournament.enabled`. Still open: Live data's "not used".
- **Answered (2026-12-22, #1499):** **A**, as recommended. A module that is switched off hides its boxes, and the Live data list says "not used".

## P · Plan and scope

### P1. The direction
- **A.** Plug in the feeds. **B.** The arena board. **C.** The living venue.
- **Recommendation: C** ([the brief](../step-12-feeds-lan-display.md#recommended-direction-the-living-venue)).
- **Answered (2026-12-22, #1499):** **C**, as recommended. The living venue is what has been built since. This step finishes it. See [drawing 01](01-directions.svg).

### P2. The issue set
- **A.** As the brief's [proposed issue changes](../step-12-feeds-lan-display.md#proposed-issue-changes): the plan issue, four build issues, #389 rewritten (or merged into #125, D7).
- **B.** One issue per feed (bot, tournament, games) and one for the LAN board.
- **Recommendation: A.** Issues by capability, not by source: a feed alone has no user-visible result.
- *Refresh (#1308):* **Still open.** Main: #389 is closed (0033) and most proposed items are built ([What main overtook](../step-12-feeds-lan-display.md#what-main-overtook)).
- **Asked anew (2026-12-22):** *Start step 12 now, with these packages?* Steps 7 and 8 stay open for your playthrough; nothing here needs it, the platform domain or the sign-in host. Most of step 12 is already built, so what is left is these six packages.
  - **A.** Yes. 1, 2 and 3 start right away, 4 once you have answered the living screen questions below, and 6 after you have seen its drawing.
  - **B.** Only 1, 2 and 3 for now; decide about the rest after your playthrough.
  - **C.** Wait with all of it until the playthrough.
  - **Recommendation: A.** The first three have no open design question. You accept every PR that changes how something looks.
- **Answered (2026-12-22, #1499):** **A.** Packages 1, 2 and 3 start once #1486 merges; package 4 once its plan (#1496) is accepted and #1491 merges; package 5 after package 1; package 6 after package 1 and its drawing. [The plan](../step-12-feeds-lan-display.md#plan).

### P3. The exit criterion
"Live data on the Main screen."
- **A.** Checkable: on the demo stack with the demo feed, each live box of the Main screen updates by push within about a second of its event (CI screenshots and a stack test); on the test server with the real bot, Right now and now playing follow real counts.
- **B.** As written.
- **Recommendation: A** ([proposed exit criteria](../step-12-feeds-lan-display.md#proposed-exit-criteria)).
- **Answered (2026-12-22, #1499):** **A**, as recommended. Done means: on the demo stack each live box follows its news within about a second, the living layout reaches every shape both ways up, and the real counts are right on the test server.

### P4. Risk classes
- **A.** Normal for the screen widgets, the LAN board, Live data and the additive contracts; **high** for the parts that read or store personal data: now playing names (presence) and the bot's history and its import.
- **Recommendation: A.** AGENTS.md's high class names personal data; the counts-only work stays normal.
- *Refresh (#1308):* **Answered in part** by [0034](../../decisions/0034-names-are-public.md): names add no risk class by themselves, so Playing now's names are not high on that ground; the bot's stored history is built (#917). Still open: the class of what is left.
- **Answered (2026-12-22, #1499):** As recommended in the refreshed pack: **normal** for all six packages. Nicks are public ([0034](../../decisions/0034-names-are-public.md)) and nothing is imported ([0033](../../decisions/0033-nothing-migrated-only-the-token-moves.md)), so A's high class has nothing left to cover.

### P5. Building before every source exists
- **A.** Build against the contracts with fixture events; a widget whose source is off stays empty and Live data says so; the gate needs only what steps 5–7 built.
- **Recommendation: A.**
- **Answered (2026-12-22, #1499):** **A**, as recommended. Everything is built and tested with pretend data where the real source is quiet.

### P6. Pizza leaves step 12
- **A.** The roadmap's "wire pizza" is done by step 5's plan; step 12's text loses it (a roadmap update by the lead).
- **Recommendation: A.**
- *Refresh (#1308):* **Answered by main.** As A: food is built (D13); the roadmap's text is #1307's.
- **Answered (2026-12-22, #1499):** Built on main. Food was finished in step 5.

### P7. A public live link or a stream overlay
- **A.** Not in step 12: a `Roadmap note:` for a later step (a read-only board at a link, guest data only, for a stream PC or a TV outside pairing).
- **B.** In step 12.
- **Recommendation: A.** It is a new surface with its own access question; the LAN board covers the venue.
- **Answered (2026-12-22, #1499):** **A**, as recommended. No public link or stream overlay now. It goes on the ideas list.

### P8. The plan issue
No `docs(briefs): step 12 (feeds and LAN display): plan` issue exists yet.
- **A.** The lead opens it (blocked by #168), and the build issues are blocked by it, as for every step.
- **Recommendation: A.**
- *Refresh (#1308):* **Still open.** Main: still no plan issue.
- **Answered (2026-12-22, #1499):** **A**, as recommended. The plan issue is #1499; the build issues #1493–#1498 wait for it.

