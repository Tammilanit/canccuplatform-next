# 0037. Finals: one running app, each side keeps its own engine, and only the news on the screens

- **Status:** Accepted (supersedes point 3 of [0030](0030-finals-integrated-one-tourney-core.md), "one tourney core"; the rest of 0030 and all of [0031](0031-mini-tournaments-after-v1-day-schedules.md) stand)
- **Date:** 2027-01-01

## Context
[0030](0030-finals-integrated-one-tourney-core.md) integrated THE FINALS mini tourney as it is and made finals-core "the platform's single engine": generalised, with THE FINALS as one preset, and the app moving to that version when it chooses. Step 7 built that engine in this repo as `packages/tourney-core` (#952), and the tournament runs on it. The app kept finals-core and has grown since (a new format, `threeqc`). Step 9's plan of 2026-12-30 ([the Finals brief](../briefs/track-finals.md#plan)) connected the app by reading it (#1721): the platform shows what the app answers.

The mini tourney runs all through our own LAN, twice a year, and between the LANs, when the platform may not be running. Two copies of its code, or two running apps, would drift apart, and a player's rank would not follow them between the two. A season can last an evening or several days, so a screen plan that grows with its length fills the hall's screens, while `/finals`, the bot's posts and the app's own pages already inform.

The product owner approved the plan of 2027-01-01 the same day, with its section on a busy LAN (#161, #1728). It decides the points below.

## Decision
1. **Each side keeps its own engine.** The app keeps finals-core; the platform keeps `packages/tourney-core` for its tournament. **The platform never calculates a Finals bracket:** it shows the teams, rounds, results and champions the app answers. The two engines may differ, and tourney-core need not follow the app's newest formats. 0030's point 3 goes; its preset and equivalence tests stay what they are, the tournament's concern.
2. **One running app.** Our LAN uses the same running app as the seasons between the events: one rank list and one history, nothing to send back and forth. Finals is not made universal: no other LAN is expected to use it, though 0030's per-event connection stays. When the app does not answer, there is no Finals at the LAN, and the platform carries on without it.
3. **One bot at a time answers `/finals`, by a switch, not by dates.** The switch is on the Finals tab, off by default; the channel posts, the crew's messages and the personal messages follow it. Between the events the old bot answers unless the crew switches; if the platform runs all year, its bot stays on. Nothing is lost either way, because sign-ups, teams and ranks live in the app.
4. **The rank follows the Discord account, in the app.** The nickname is only what is shown. This is work in the app's own repo; the platform keeps no rank.
5. **Only the news takes the main spot.** A new season, the teams drawn and every result: each a short card in the main spot. The last result brings the champions on the whole screen. Nothing else takes it: no turns while matches are played, the final does not hold it, and a run-of-show item does not bring it. In between, Finals stays small: a tag beside the clock while a season is open and a small box in the regular turns. A match is called live only when people are in its teams' voice rooms.
6. **The app gains three things, in its own repo:** the players of a season for the bot (their Discord accounts), an undo of the latest result, and the rank by Discord account. They are pull requests there, merged by its author or the product owner, because a merge there goes live.

0030's other points stand: integrated as it is, in its own look (point 1); one connection per event (point 2); Tournament's competitions (point 4, narrowed by 0031); Games without competitions (point 5); a Finals champion adds no Tournament points (point 6). 0031 stands: mini tournaments for other games wait until after version 1.

## Consequences
- **0030:** its Status line points here. Its known limit "Two users of one core" no longer holds: the app and the platform do not share an engine.
- **The Finals brief** ([track-finals.md](../briefs/track-finals.md#plan)) carries the plan as approved: when Finals is on the screens, every case with the package that owns it, the packages of epic #161 and the new drawings. The champions' default time becomes 3 minutes.
- **The packages:** the screens get the tag and the small box (#1730) and the news cards (#1723) in place of the bracket in the main spot; the bot gets the channel posts and the crew's messages (#1729), a personal message when a match is ready (#1733) and voice rooms for the teams (#1731); a runbook for the LAN closes the step (#1732).
- **Contracts:** none change here. What the app adds is read additively by the packages that use it.
- **Other games later:** the screens' Finals parts take teams, rounds and names as data, with THE FINALS' look on top, so a later mini tourney can use them. Nothing is built for that now.
