# Step 7 · The tournament: design

> The design the product owner approved on 2026-11-30, with every round 1 answer in its appendix: the first comment on #915, recorded as is. Only links were adjusted to work from this folder (the appendix's question anchors point into [questions.md](questions.md)), and the organisation is named by its repo slug. The [Plan](../step-7-tournament.md#plan) turns it into the step's issue set; where the Plan places something differently (the core in this repo), the Plan says why.

**Status:** draft for the product owner's approval (2026-11-30). Sources: the step 7 pack (#126, #682, brief and question bank as of 2026-11-22), the audit of every tournament decision since (2026-11-30), the PO's round 1 answers on the Tournament Decisions page (83 answers, appendix), and the brainstorm with the PO on 2026-11-30. Where this document and the appendix disagree, this document wins.

## 1. Intent

One long, event-wide **tournament** that people love to take part in: several sessions in different games over the weekend, points per session, standings everyone follows on the screens, a grand final, and an award ceremony. It is a fun LAN competition, not a serious esport: no disputes machinery, the crew has the last word.

Team games are what people love most, so a session must be able to run **more teams than fit in one match** (a bracket) as easily as a single match. The crew's work must be **streamlined**: one flow, one timeline per session, buttons that do the Discord work (voice moves, messages) for them, and an AI that drafts the scores from screenshots.

The screens are part of the experience: before, during and after a session the tournament **owns the hero**, alive and pulsing (the PO: "constant hype").

**Success:** at the next event, the crew runs every session from the crew page and Discord without a spreadsheet, a bracket session of 4–8 teams runs without confusion, and the standings and reveals on the screens get cheers.

## 2. Goals, non-goals, anti-goals

**Goals (v1 = step 7, two waves, the gate needs both):**
- Sessions in any game, each run by a **game master** through a timeline (section 5).
- Three session modes: **one match**, **team best of N** (1, 3, 5), **solo over several rounds**; and **bracket sessions** (section 6).
- Scoring from screenshots (AI draft), voice rosters and registration, settled by the game master (section 7).
- Season points, standings, a solo grand final, awards, champions page.
- Several tournaments per event (one by default); a player may enter several.
- The bot's tournament side: `/tournament` (legacy set), lobby and team voice rooms, voice moves, DMs.
- The screens and hub feeds; wave 2: the show (spotlights, recaps, clips and photos).

**Non-goals (v1):**
- Teams that players form themselves (a leader's link or code): later, maybe with mini tournaments.
- Two-sided result reporting and disputes.
- Mini tournaments for any game in the Games track (after v1, 0031): but the match runner is built so that they reuse it (section 4).
- Per-player skill ratings carried between events beyond "earlier results in the same game".

**Anti-goals (a failure even if it works):**
- The crew has to do routine Discord work by hand (moving people to the lobby or team rooms, messaging the missing ones, creating rooms): the buttons do it; a manual move stays possible.
- A bracket session triggers mini-tournament screens or flows meant for another purpose.
- A wrong screenshot moves the standings without a person confirming.
- Something happens automatically that the game master cannot step back from before Lock.
- Two crew members press the same buttons on one session without knowing.

## 3. Constraints

- **Members only:** to play you must be a member of the event's Discord server with a Discord account there (U12 B, PO note). Sign-in is Discord.
- **Names are visible** in every tournament list: competing is not private (L7 B, L13 note). `name_hidden` (#880) does not apply to tournament lists.
- **The tourney core** is the pure engine (formats as data, rounds, winners advance, losers rounds, team building; no I/O, no clock). Today (`finals-core` v1.0.1) it is THE FINALS only: seven hand-written formats, teams of exactly 3, lobbies of 3–4 teams. **PO decision 2026-11-30:** the core moves under the organisation as **`tourney-core`** (`Tammilanit/tourney-core`) and is developed there; the finals mini tourney repo pins its current `finals-core` release and migrates later. The original author agreed to whatever we do as long as the mini tourney repo stays compliant; so plan #681's "each release waits for the author's OK" no longer applies to `tourney-core`. Generalising it (plan #681's C2–C5: any team size, 2..N teams per match, formats as data, templates) is **the first package of step 7**, built by our workers in the new repo.
- **Finals stays separate:** THE FINALS mini tourney is for fun and runs between events; the Tournament is the event-long competition (F1 note). `/finals` keeps exact legacy behaviour (PO 2026-11-28).
- Contracts are additive unless the PO approves a break; the new `matches` contract is new, so not a break.
- Usage this week is tight: mockups minimal, only key sheets.

## 4. Approaches considered (the PO picked C)

- **A. The match runner inside the tournament module.** Fastest now; the Games track would have to cut it out later.
- **B. A shared code package** (like the kit) used by tournament and later Games. Code shared, but each module keeps its own tables, rooms and screen wiring: data and flows twice.
- **C. Its own small module, `matches`** — **picked.** Every session is a **run**: a one-match session is a run with one match, a bracket is a run with rounds. The tournament module keeps the season (sign-up, points, standings, final, several tournaments). Games' mini tournaments later become another **purpose** of run with their own screens. One code path for every session; the cost is one more contract designed now (high risk).

**Why C:** it is the most streamlined for the crew (one timeline for every kind of session) and gives the Games track its mini tournaments almost for free, which the PO asked for.

### The split

| Module | Owns |
|---|---|
| **`matches`** (new) | Runs: purpose (`tournament_session`, later `mini_tournament`), format, rounds, matches, teams, keep-apart pairs, the runner's timeline and its steps, voice room plans, roster snapshots, screenshot scoring drafts and settled match results, the bracket preview. Events: `matches.run.*`, `matches.match.*`, `matches.round.*`. Calls the core for formats, next rounds and team building. Calls the bot for rooms and moves. |
| **`tournament`** | Tournaments (several per event), sessions (game, time, mode, sign-up), registrations, the season's points and standings, awards, the grand final, champions page, the crew page shell and rights, `/tournament` data. A session creates its run in `matches` and turns the run's final placements into season points. |
| **bot** | `/tournament` (register → sign-up button, schedule, my-registrations, leaderboard, admin → crew page link). Lobby and team voice rooms in the `match_voice` category; moves; roster snapshots; DMs. |
| **screen, moments, notify, hub** | Feeds and moments per run and session; the hero during tournament time (#787 hype). Purpose decides which flows a run triggers. |

## 5. The session flow and the game master

**Who:** "game master" is a hat, not a role. Rights stay as decided (D12): **tournament lead** (settings, award types, create and edit sessions, corrections after publishing) and **tournament crew** (run any session, all its buttons, scoring). A crew member taps **Run this session**; the page shows "Run by Mika"; anyone else of the crew can take over with one tap (like pizza's take-over). Several sessions or several bracket matches can each have their own person.

**The timeline:** the crew page shows each session as a timeline of steps, each with clear instructions, what it will do, and its button. The schedule prepares; the game master advances. Steps a mode does not need show as "not needed" (the flow is the same for every mode).

1. **Sign-up** (scheduled): opens and closes on the schedule; nudges on the screens and in Discord when closing soon (U20); latecomers can still be added later.
2. **Lobby opens by itself** at about T−15 (a setting); people may join on their own.
3. **Move to lobby** (button, any time): the bot moves the registered people who are in voice into the lobby. Not automatic, because games run late ("a merciful move", U21 B).
4. **Take the roster** (button): a snapshot of the lobby. The list shows registered people in the lobby, **registered but not in voice** (marked), and **unregistered people in the lobby** (marked "possible: in the lobby, not registered"; they are **not** registered by this).
5. **Make the teams** (team modes): random or by hand, with a **balance suggestion** (section 8) and **keep apart** pairs; the leftovers are shown for placing. Not needed in solo mode.
6. **Announce the teams** (button): the teams go on the screen; voice users are moved into their team rooms; registered people not in voice get an urgent DM with their team and room; anyone still not in voice is shown on the big screen with the room to join (U22).
7. **Lock and start** (button): everything is locked in; a second roster snapshot of the team rooms (or the lobby in solo) is the base for scoring.
8. **Play.**
9. **Start scoring** (button): the screen says the match is over and scores are being settled; people are asked to send photos and clips (section 9).
10. **Score** (section 7).
11. **Score ready** (button): the reveal on the screen; all standings update.

**Knobs (side actions on the timeline, each until it stops making sense):**
- Session: delay (times shift), cancel, reopen sign-up, change the mode before Lock, hand over to another crew member.
- People: add or remove a player (latecomers until Lock), take a new roster, move one person to a room, re-send someone's urgent message.
- Teams: re-roll, swap two players, pin a player to a team, keep two players apart, place leftovers.
- During play: restart the match after a crash (teams stay), substitute a player. A member leaving mid-session needs nothing automatic (E8).
- Scoring: add a screenshot again, edit any result, mark a no-show, extra points and awards, re-open after Score ready as a logged correction shown on the leaderboard.
- **Undo:** every step can be stepped back until Lock; after Lock only Cancel, Delay or Restart.

## 6. Modes and brackets

**Modes (a session setting):**
- **One match:** placements from one game.
- **Team best of N** (1, 3, 5): the same teams across maps; map wins decide; it stops early once decided.
- **Solo over several rounds:** each round's in-game finishing order, summed or averaged (a setting); ties are allowed and everyone tied shares the place and its points.

**Brackets (in v1, wave 1):** for sessions with more entrants than one match holds. The core is generalised first: **any number of players per team, 2..N teams per match**, byes, best of N per round.
- **Formats in v1 (PO 2026-11-30):** **single elimination** (optional third-place match), **double elimination with a losers bracket** from day one (the losers-bracket winner can still win the session), and **one heat**: a single match of 3..N teams or players (games where more than two teams play at once). **In the tournament there is always one heat only** (PO 2026-11-30), to keep sessions short; heats that advance over several rounds stay in the core for the Games track's mini tournaments.
- **Lean and quick (PO 2026-11-30; limits are the lead's proposal):** a tournament bracket has **at most 8 teams**; every bracket match is **best of 1 by default**, configurable per session (and for the final separately) to **1, 3 or 5** (PO 2026-11-30); double elimination is offered but the preview shows it as the longer option. The preview shows an **estimated session length** next to each format, from the game's match length in the session form, so the organiser picks the quick one.
- **Lead's call:** in double elimination, if the losers-bracket winner wins the grand final, no second "reset" final by default (a per-session setting).
- The organiser picks a **format** when setting up the session; a **live preview** shows how the current sign-ups split for each team size (e.g. 20 players: teams of 5 → 4 teams single elimination; teams of 4 → 5 teams with a bye; teams of 2 → 10 teams), updating as people sign up or the size changes. The preview's formats come from the core (an addition next to `formatForTeams(n)`: list every fitting format for n teams).
- A bracket is **rounds of simultaneous matches**, each with its own teams, voice rooms and screenshots, possibly its own game master. At the end of a round everything **syncs**: winners advance, losers go to the losers bracket where the format has one, until two teams meet in the final. "Next round" opens when every match of the round is scored, and fills itself from the results.
- Each match of a round has the same steps as section 5 from "Announce" to "Score ready" (per match), shown side by side.
- **Points by default:** the winning team's players 1st (3), the losing finalists 2nd (2), everyone else who played "took part" (1). The lead can change the mapping per tournament (e.g. something for semi-finalists).
- The screens show the bracket filling in live (Screen's `bracket` widget, fed for the first time).

**The grand final:** a **solo game, no bracket and no teams** (PO, repeated 2026-11-30), possibly several rounds; the finalists (default 4, a setting, decided earlier) from the standings.

## 7. Scoring

As decided in D21 (lead round 4) and extended by the PO (U8, D26–D28):
- **Three sources side by side per person:** registration, voice roster (the Lock snapshot) and the screenshots. Agreement fills in; a missing source shows a warning; people from the lobby who were not registered appear as "possible" rows and become registered **only when the game master scores them**.
- **Screenshots:** the game master uploads the final score screens; the AI reader (Haiku 5.5, the pizza reader's provider setting) drafts placements, names and per-player stats; **uncertain matches are marked clearly**. Several screenshots of one match merge; the most complete (most players, latest score) leads (D27). Players may also upload screenshots: they land as drafts in the game master's queue and count only on the game master's save (D26 B).
- **In-game names** are remembered per person per game after the first link.
- **Tap to place**, awards on the player row (⭐) with a live standings preview; the AI suggests MVP and fun stats (most kills, deaths, dominating) with their grounds; **the crew has the last word** and may give any extra points and awards (D28).
- **No-show:** registered, not in the lobby, not in the screenshots (U10), decided at scoring.
- **Score ready** publishes: the reveal on the hall screen, the standings, the hub.

## 8. Teams

- **Solo sign-up only**; teams are made per session (U2 A, U3 A, U23 A).
- **Balance suggestion:** the core's `teambuilder` (most even total strength). A player's strength is **their earlier results in the same game** on the platform; someone new counts as average. It only suggests; the game master decides. (THE FINALS feeds it its own ranks; the tournament does not use those.)
- **Keep apart** is per session; the next session of the same game offers last time's pairs as a one-tap suggestion, never applied by itself.

## 9. Screens, hub, Discord, footage

- **Screens:** during tournament time the tournament owns the hero with lots of motion (L3, L4, O15 notes); phases follow the timeline: lobby open (who is in, who is missing), teams revealed, live (the match or the bracket), scoring (people's photos and clips with the session's scores as an overlay), the reveal. They map onto the platform's hype (quiet, building, live, after; #787). A run's purpose decides which flows it triggers: a tournament session never triggers mini-tournament screens.
- **Hub:** my sessions, my team and room, the urgent "where to go", sending photos and clips; the Play tab (L1).
- **Discord:** `/tournament` (legacy set); the `tournaments` channel and the `match_voice` category from step 6; voice rooms per match, cleaned up after the session; nobody moved without the game master's button.
- **Footage:** from the hub (main path, tagged to the session) and from posts in `#tournaments` picked up by the bot, into **one crew queue**; the #photos reaction path (#912) and the photo wall share the same store (D32 A). Clips are muted by default; the crew may allow low sound per item. Storage per event (D25), with room for other files too (D31 note). Wave 2 builds the show around it.

## 10. Waves

- **Wave 1, the tournament end to end:** tournaments and sessions, sign-up and nudges, the `matches` module with all modes **and brackets**, the game master timeline and knobs, the bot's lobby and rooms and `/tournament`, scoring with the screenshot reader, standings, the grand final with the player card, the core screen moments (last call, match called, the reveal, the race to the final).
- **Wave 2, the show:** spotlights, game-stat highlights, rivalries, recaps, best moments, clips and photos with moderation and showing rules.

## 11. What's left to the builder (the plan)

- The `matches` contract (API, events, the purpose field) and the tournament contract on top; the issue split (likely: core preview addition; `matches` module; tournament module; bot tournament side; screens and hub feeds; wave 2 show).
- The core in `Tammilanit/tourney-core`: C2–C5 generalised (any team size, 2..N per match, templates single elimination, double elimination, heats), plus the "every fitting format for n" list for the preview; the mini tourney pins `finals-core` as it is.
- Minimal mockups: the game master timeline, the team maker with keep apart, the bracket preview, the scoring page with "possible" rows, the screen phases (one sheet each).
- Rewrite #127–#129 and #61 (goal and exit without "mini tournaments for any game"), #66, roadmap OC8, `contracts/notify.md`'s match check-in codes, #788's demo (a bracket session is now in scope).
## 12. Calls the lead made after the builder check (for the PO to check)

- **Events stay where consumers expect them.** Moments, the bot's roster and the catalogue are built on `tournament.*` events (`tournament.match.called`, `tournament.scoring.started`, …). For runs whose purpose is a tournament session, the **tournament module keeps emitting those** (derived from the run's own `matches.*` events), so no consumer changes and nothing breaks; `matches.*` is the run's own, new contract. Mini tournaments later get their own events.
- **The `matches` contract stays small:** purpose, format, rounds, matches, teams (with a `formed_by` value: `crew` or `random` now; `self` can be added later), keep-apart, timeline steps, rosters, results. What later mini tournaments may need (self-made teams, their own ratings, two-sided reporting) comes as additive values then, not hooks now.
- **Bracket matches may be best of N** (a per-round setting, Bo1 by default; the final may differ).
- **Footage line between the waves:** wave 1 has only the **score screenshots** (scoring). Everything else is wave 2: asking people for photos and clips at "Start scoring", the hub upload, the `#tournaments` pickup, the crew queue, the overlay, the codec (D30). **Per-event storage** is a platform piece (D31: other files too) that wave 2 needs; it is planned as its own issue, not inside the tournament.

## Appendix: the question bank as answered (round 1, 2026-11-30)

Each line: the question, the option chosen (or the decision recorded since 22 Nov), and the PO's note. Where the conversation above decided otherwise, the conversation wins.


### U · Who uses it and how

- **U1 The competitive shape** — **C**: The season as the spine; inside a session, matches and rounds are an option (heats, rounds, a small knock-out), drawn as a bracket on the screen (direction C).
- **U2 Solo, teams or both** — **A**: Solo only, as the legacy; teams form in voice. — PO: “Everyone should register to any session as individual player. Teams are then formed either by the "game master" who is the tournament admin / crew, for example, to balance the teams nicely, or just by some randomization. Then the players are let known to which team the belong, and to which voice channel they should join from the lobby channel. We should even think of the possibility of the Bot automatically moving all Tournament participants to the Tournament Lobby at certain moment, for example when the Game Master clicks a button on the Torunament admin page. I don't know how to handle those who're not active on Voice at that moment, they probably have to join manually.”
- **U3 How teams form** — **A**: A leader creates the team and shares a link or a short code; others join until the close (esports platforms). — PO: “Teams are "random" in general -- at least not initially we are allowing "team leaders forming their dream teams". This might be a thing to do later, or maybe once we get the general mini tournaments running. For now, random teams, then fixed by the gamem aster.”
- **U4 What the player sees of the timeline** — *decided earlier:* A
- **U5 Capacity** — *decided earlier:* A
- **U6 Solo players in a team session** — **A**: They register alone; at the close the crew places them on short teams, by hand or by "fill from the standings" (balanced by points).
- **U7 Giving up a place** — **A**: "I can't make it" until the close frees the place at once; after the close it asks the crew (the legacy's wording), and before the start the crew can still free the place or reopen registration ([U19](questions.md#u19-reopening-registration-for-a-while)).
- **U8 Who enters results** — **A**: The crew enters every result, autofilled from the voice roster (the legacy), on the desk or the crew phone. — PO: “We did have the options already discussed earlier: - Voice roster autofill - Screenshots uploaded from final scores by the crew, and machine-read by Antrhopic API / Haiku 5.5 - Manual ticking in the tournament crew page - Consider also allowing players to upload their screenshots, this might cause disputes. - The most complete result page should "win" (all players included, latest score possible). This is also true for games that are not team games, also there we generally can fill the scores from the screenshots, etc. When filling scores v ia screenshots, we can also add funny statistics like most kills, most deaths, dominating, mvp, etc., with grounds :) So, we still might want to iterate on this, and please check the older discussionas a well.”
- **U9 The check-in window** — **A**: The bot opens a lobby voice channel about 10 minutes before the start (a setting) and pings everyone who signed up; being in the lobby is the check-in; the crew marks others present. It closes at T−5 (a setting). **Changed (lead round 7):** no button and no stage QR; the lobby is the way in ([mockup 04](04-session-evening.svg), [D6](questions.md#d6-check-in-through-notify)). — PO: “Check in is via being in the lobby, or being present in the game (AI-processed screenshots, etc.).”
- **U10 No-shows** — **A**: Players not in the lobby (and not marked present by the crew) are marked no-show (0 points); each gets a push (and a DM in step 6); the crew can undo until the session ends. Nobody is replaced from a list; the crew may reopen registration ([U19](questions.md#u19-reopening-registration-for-a-while)) to fill places, and a team gets a substitute from its own roster first. — PO: “Not in the lobby, not in the game screenshots.”
- **U11 The final** — *decided earlier:* A
- **U12 Players without an account** — **B**: Only members can play. — PO: “Very heavily preferring "only members can play".”
- **U13 The match page** — **A**: The match page shows the opponents, where (a stage or station), the voice rooms, an optional lobby id and password hint, the state and the result; "Report a problem" opens a note to the crew.
- **U14 The crew phone** — **A**: The desk works at 390 px: what to do next first, then what needs the crew, the lobby and the show (hold, skip, spotlight now), mark present, a quick result, the champion photo.
- **U15 Spectators** — **A**: Standings, a live session and the champions page are readable by anyone at the event (members and guests of the hub), without signing in.
- **U16 Champions page** — **A**: One page per event: the final's top three with photos, then each session's winner, kept after the event. — PO: “The photos should be made possible to add at any time, either during scoring of the session or afterwards.”
- **U17 Walk-ins** — **A**: The roster flags them; the crew may add them as registered with one tap (the legacy's `add_as_registered`).
- **U18 What the bot needs from the module** — *obsolete since:* Obsolete premise: step 6 did **not** build the bot's tournament side; its plan moved it to step 7 (P10). The legacy `/tournament` command goes at the switch, and `/finals` must answer exactly as the legacy one does (you, 2026-11-28).
- **U19 Reopening registration for a while** — *decided earlier:* A
- **U20 Signing up without missing out** — *decided earlier:* A
- **U21 Moving people to the lobby** — **B**: A game-master button "Move everyone to the lobby". — PO: “B is better because sometimes games can be delayed, etc. It should be merciful move :)”
- **U22 How players learn their team and voice room** — **C**: A, and B for anyone the bot cannot move. — PO: “First we move all registered players to lobby, those who are not in voice will have to join it manually. Game master forms teams. Once teams are done and all are in lobby, another push of button (e.g., "ready" button in tournament admin page) moves the people to their team's voice channel. Those who are not in voice will be announced on the big screen, with info on which channel to join.”
- **U23 Self-made teams in v1** — **A**: Solo sign-up only; the game master balances teams or draws them at random.

### L · Look and feel

- **L1 Where the tournament lives in the hub** — *decided since:* Decided on #781 (2026-11-23): hub tabs Now, Schedule, **Play** (my sessions, nudges, teams, the evening, standings, player card, Finals tile), Food, Alerts; "Register for a tournament" on Now; For you first when something is due within 30 min.
- **L2 The organiser pages** — **A**: One Tournament entry in "Run the event": tabs Sessions, Standings and final, Players and teams, Settings; each session opens its desk (Desk, Matches, Players and teams, Results, History).
- **L3 The screen during a session** — **A**: The Pulse shows the bracket (when the session has rounds) or the standings as the hero, with the session card's "scan to join" QR; Moments' rules and presets do the peaks. — PO: “When tournament is near, ongoing, or just finished, screen should fill content from the tournament and keep it prioritized so that there's constant hype ongoing.”
- **L4 Match called on the screen** — **A**: Moments' built rule (and preset 3): the teams, where, the voice rooms and a countdown, 30 s, then the rail until the match starts. — PO: “Want to have the tournament really present on the screen when the joining is starting, teams are being created, game is being played, and results have been scored. Hero preferred, and we could even use some other block as the tournament side information.”
- **L5 The champion moment** — **A**: Moments' Champion preset on the final's result: sting, winner card with the photo, the bracket.
- **L6 Game art** — **A**: Found automatically from the session's game name by the legacy's cover-art chain (signup-site T12: cache, then Steam search, then IGDB), or from a pasted Steam store link; the catalogue's cover wins when the game is linked; the crew can replace the art ([D23](questions.md#d23-the-session-form), [mockup 05](05-sessions.svg)).
- **L7 Names on the screen** — **B**: Always full names. — PO: “This is not private info.”
- **L8 The rules page** — **A**: The organiser writes it as text; points, ties and the final's size are inserted from the settings.
- **L9 When results show** — **A**: Each match's result shows when saved; the session's points when the session ends.
- **L10 The screens around the tournament** — *decided earlier:* A
- **L11 PC and phone are equal** — *decided since:* Decided (#781): Web Push on the PC browser, equal to the phone.
- **L12 The hype curve and Screen's zones** — *decided since:* **Decided and built** (#787, 2026-11-25): per zone the hype goes quiet → building → live → after, from public tournament and ceremony items; stories move from the rail to a grown rail to the hero. No layout switch is needed.
- **L13 "Don't show my name" in the tournament** — *not answered yet* — PO: “This is not an option. Should be visible.”

### D · Data and integrations

- **D1 Tournaments, sessions, matches** — **A**: Tournament → Session → Match → Result, with Team and Registration; one tournament per event by default, several allowed. — PO: “Matches -- just consider that if we don't plan to make brackets in the beginning, can there be more than one match per session?”
- **D2 Formats and points** — *decided earlier:* A, editable, with B available
- **D3 Standings and tie-breaks** — **A**: Points, then more first places, then more sessions played, then a tie-break game the crew records.
- **D4 The voice handshake** — **A**: As the catalog: `tournament.scoring.started` → the bot's `bot.voice_roster.captured` (members with `dwell_seconds`); `bot.voice_channels.created` and `.removed`. The qualifying dwell (10 minutes) is a tournament setting sent with `scoring.started`.
- **D5 Presence opt-out and check-in** — *obsolete since:* Obsolete: `presence_opt_out` is gone. You decided 2026-11-29: **nobody hides from counts or voice rosters**; only "Don't show my name" (`name_hidden`) in named lists. **L13** asks what that means in the tournament.
- **D6 Check-in through Notify** — *decided since:* Decided on #781 (2026-11-23): match check-in is **being in the lobby voice channel**; the QR stays only for the venue check-in. Your U9 note adds the game screenshot as a second source.
- **D7 Corrections and the history** — **A**: A result is versioned; a correction needs a reason, emits `tournament.result.corrected` with the whole new list, recomputes the standings and shows a note on the match; the session's History lists every crew and scheduler action.
- **D8 The built contracts' gaps** — **A**: Add the fields in #127's contract (additive), and fix the consumers in the package that first emits.
- **D9 Photos** — **A**: Four slots per final (winner, second, third, the moment), in the tenant's files volume, taken on the crew phone or uploaded; no consent tick (the crew's own photos of the event; the crew can delete); deleted with the player's data on request.
- **D10 The hub's reads** — **A**: `GET /api/tournament/me/matches` (my sessions and matches with state, where and when) and `GET /api/tournament/me/summary` (For you cards); pages update by server-sent events from the module, keyed by the session's `revision`.
- **D11 Pushes and DMs** — **A**: Notify's tournament topic as declared (registration opened; check-in opened; match called, urgent), plus "registration open again" (a reopening, to registrants and the tournament's followers), "you're out (no-show)" and "session moved or cancelled" in the personal part; the bot's DMs (step 6) follow the same events.
- **D12 Rights** — *decided earlier:* A
- **D13 Seeding** — **A**: From the event series' earlier results (#150's series) when the session has rounds, else from this event's standings, else random; the crew may reorder.
- **D14 Clone and series** — **A**: `POST /api/tournament/clone` copies the tournament, its sessions (shifted) and settings, not registrations, teams or results (tenants contract).
- **D15 The games catalogue** — **A**: A session links a catalogue game (`game.id`) when there is one; otherwise a name only.
- **D16 Export and personal data** — **A**: `GET /api/tournament/me/export` and `DELETE /api/tournament/me` (registrations, check-ins, results as the player's own); anonymisation after 12 months keeps counts and totals.
- **D18 The core as a dependency** — **A**: Pin the core's 2.0.0 tag; when a competition starts, store the built format (the core's data) and each draw's seed with it, so a running competition never changes under a later core version and every draw can be replayed.
- **D20 Awards** — *decided earlier:* A
- **D21 Scoring from a screenshot, three sources and a reveal** — *decided earlier:* A
- **D22 Clips and photos from participants** — *decided earlier:* A
- **D23 The session form** — *decided earlier:* A
- **D24 The player card** — *decided earlier:* A
- **D25 Storage for the footage** — *decided since:* **Decided on #127 (2026-11-28):** a per-event storage setting: the platform volume within quota by default, or the event's own S3-compatible storage; if it is unreachable, the item stays on the platform and is retried, so nothing is lost. **D31** asks how far the setting reaches.
- **D26 Players' own score screenshots** — **B**: Players may upload; uploads land as drafts in the crew's queue and count only when the crew saves.
- **D27 Several screenshots of one match** — **A**: The reader merges them; the most complete (most players, latest score) leads; the crew can override.
- **D28 Fun stats from screenshots** — **A**: Highlights with the stat as the reason (most kills, deaths, dominating); an MVP suggested, the crew confirms it as an award. — PO: “AI can recommend MVPs etc based on the screenshot reads. Crew always has the last word, and crew can also manually give whatever extra points and awards as it wants.”
- **D29 The lobby roster before the close** — **A**: The bot sends a lobby roster when check-in closes (an additive event).
- **D30 Clip codec** — **C**: A when possible, else B.
- **D31 How far the per-event storage reaches** — **A**: Tournament footage only, for now. — PO: “Also B in the sense that we need also space for other files than the tourney footage.”
- **D32 #photos, the photo wall and the clips queue** — **A**: One store: pictures a crew member reacts to in #photos count as approved footage too.
- **D33 Who owns a session's game and art** — **A**: The session picks from the Games catalogue (featured first) and takes its art; the tournament's own art chain only for games the catalogue lacks.

### E · Edge cases and failure

- **E1 Races** — **A**: As recommended below.
- **E2 A session moves** — *decided earlier:* C
- **E3 The bot is down** — **A**: Every step has a manual path: no voice rooms means results by hand; the desk shows the bot's health and a "ask the bot again".
- **E4 The module restarts mid-session** — **A**: As recommended below.
- **E5 A correction after the final cut** — **A**: Allowed with `tournament.final.manage`; the standings change, but confirmed finalists stay unless the organiser re-confirms.
- **E6 A called team does not come** — **A**: The crew decides: wait, forfeit or rematch; no automatic forfeit.
- **E7 A team short at the close** — **A**: It goes to the crew: fill from solo players (U6), play short, or remove the team (registration may be reopened, U19, to bring a replacement).
- **E8 A team member leaves mid-session** — **A**: As recommended below. — PO: “This does not need anything automatic.”
- **E9 A session cancelled or ended early** — **A**: Cancelled: no points, registrants told with the crew's reason. Ended early: results saved so far count.
- **E10 Overlapping sessions** — **A**: Warn, never block; the crew sees overlaps on the desk.
- **E11 A check-in by someone not registered** — *obsolete since:* Obsolete: it was about Notify check-ins, which the cup no longer uses (D6). Someone in the lobby who did not register is a walk-in (U17, D21).
- **E12 Duplicate events** — **A**: As recommended below.
- **E13 The format mix-up bug and other legacy bugs** — **A**: Move that test to the Finals track; in step 7, add regression tests for this module's own legacy bugs: the first room pre-picked as the winner, the close time that differed by path, dates compared as strings, name-keyed identity merging two players, no tie-break.
- **E14 The uplink drops** — **A**: As recommended below.
- **E15 A tie in the final itself** — **A**: As recommended below.

### O · Operations and scale

- **O1 The scheduler** — **A**: A scheduler in the container with due rows in Postgres, taken with `FOR UPDATE SKIP LOCKED`, as step 5's plan settled for pizza; it publishes the timeline and survives restarts and replicas.
- **O2 Scale: the large event** — **A**: As recommended below. — PO: “Naturally, in case of that amount of players, the tournament becomes huge, so it would need the bracketing system or several tournaments per event.”
- **O3 Timeline defaults** — **A**: Reminder T−60, close T−30, check-in T−15 to T−5, voice rooms T−15, cleanup backstop T+3 h; each an event setting, a session may override the close and check-in; each of these steps starts by itself at its time.
- **O4 Time zone and event days** — **A**: As recommended below.
- **O5 Several stages at once** — **A**: `where` on a match (a free name from a per-event list), and the desk filters by place.
- **O6 Retention** — **A**: As recommended below.
- **O7 Demo data** — **A**: As recommended below.
- **O8 The manual path** — **A**: As recommended below.
- **O9 Copy from the last event** — **A**: As recommended below.
- **O10 After the event** — **A**: A CSV of the standings and every result for the organiser; the champions page stays.
- **O12 The tournament runs itself** — *decided earlier:* A
- **O13 The show presets** — *decided earlier:* A
- **O14 The tournament desk and the crew desk** — **A**: The crew desk shows tournament items and links to the tournament desk and crew phone.
- **O15 Show phases and the platform hype** — **A**: The six show phases map onto quiet, building, live and after; presets choose the content, the hype sets the size. — PO: “It's very important that during tournaments the screen is alive and hyping around the tournament, it should take over the hero preferably, and have lots of effects around it, pulsating and lively. Content should be revolving around the tournament all the time before, during, and after a session.”

### P · Plan and scope

- **P1 The direction** — **C**: The cup, live.
- **P2 The issue set** — **B**: Rewrite them and add two: the player's pages in the hub, and the tournament on the screens and in Notify (the brief's proposal).
- **P3 The exit criterion** — **B**: The brief's concrete run on the demo event with a fake bot: register, a team, a closed session with a place left reopened for a few minutes, check-in, a called match on a phone and a screen, results with an award, a correction, the standings live, a crowned final.
- **P4 Brackets in step 7** — **B**: Matches and rounds as data (0027 allows them), "winners advance" fills the next round, the crew edits any match; Screen's `bracket` widget draws them. No elimination engine, no double elimination. — PO: “It has to be done in phases... first version of the Tournament system does not expect the Brackets, it shall be one match per session. However, we want to have the possibility for brackets in the future, for example to be able to divide a group of 40 players to 8 teams and then play a mini-tournament bracket as one session to figure out the winner team.”
- **P5 The screen and hub feed in step 7** — **A**: Feed Screen's `bracket` and `leaderboard` and the session card's "scan to join" QR in step 7 (a new issue), and register Notify's topic. **Changed (lead round 7):** the QR opens that session's sign-up; it no longer feeds `checkin_qr`, because the lobby is the check-in.
- **P6 The bot's side and the order** — *obsolete since:* Obsolete: "#123 (step 6) builds against the catalog". #123 is closed; the bot side is step 7's own work (P10).
- **P7 The hub pages** — **A**: As recommended below.
- **P8 Several tournaments per event** — **A**: One by default; a second ("Demo Kids Cup") is possible from the start, each with its own standings. — PO: “We need to be able to support multi-tournament event since for large events one tournament only is not very feasible. Default is one tournament for now.”
- **P9 The core before the first build package** — **A**: Step 7's first build package starts only after 2.0.0 is tagged; until then the module's packages may write their contract and model but no code that calls the core.
- **P10 Where the bot's tournament side lands** — **B**: A new step 7 issue: the bot's tournament commands, lobby, match voice and roster.
- **P11 When brackets arrive** — **A**: After v1, with mini tournaments.

### F · Finals beside the tournament

- **F1 Where Finals and Tournament meet** — **A**: **The screen:** never in one widget; a THE FINALS card (the app's bracket or champion, in its own graphics and theming) is its own claim, ranked below a live official session and the cup's Champion (55). **Moments:** a Finals champion is a moment of its own, started through the external-app hooks of the Apps track (#193), never by a `tournament.*` event; the official final's Champion stays Tournament's (`finals_result`). **The hub:** one Play list with the official tournament and a THE FINALS tile that opens the app with the platform's sign-in link. **Champions:** separate pages. — PO: “The Finals Mini Tourney and the Tournament are two separate things, Finals Mini Tourney is for fun, and the Tournament is a full-event lasting long tournament with several sessions, scoring, and crowning of the winner, award ceremony, etc.”

