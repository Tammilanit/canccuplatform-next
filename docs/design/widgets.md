# Widget catalogue

One entry per widget a screen can show. A widget is drawn by a theme template from its view-model; it never reads other data. Sizes are for a 1920×1080 screen and scale with it; nothing is under 33 px. "Levels" are the motion levels: none, calm, lively, party.

**Rules that hold for every widget**

- **Cues hold.** When a widget's box gets a cue, the move is small and takes about 0.6 s; a frame and soft glow then stay on the box for 60–120 s and fade over 10 s.
- **The hero role.** In a Dashboard any box can hold the hero role; a showcase grows that box to 2 × 2 and the other widgets shrink to a one-line headline (label and main value) until it ends.

- **States.** *Empty*: the widget is skipped in its box's rotation; a box with nothing to show follows the zone's `idle` setting. *Stale* (the source has not answered for 2 minutes): the value stays, dimmed to 60 %, with "as of 18:40" at 33 px. *Offline* (the screen lost its uplink): clocks and countdowns run on; live numbers freeze and show "as of"; anything that would mislead (a check-in code, a food status) hides.
- **Numbers roll; they never jump.** A changed number rolls to its new value in 0.7 s. At the none level it swaps.
- **Trend markers.** A statistic that rose or fell carries the trend marker: a drawn triangle, never a ▲ or ▼ glyph, up in the theme's ok colour and down in its down colour, with a soft glow, centred in its text's cap band (#1088, [r3-trend-marker](screen-redesign/r3-trend-marker.webp), [r2-style.md](screen-redesign/r2-style.md#component-the-trend-marker-round-3-frame-r3-trend-marker)). With no change nothing is drawn. The marker compares the average of the last 10 minutes with the 10 minutes before. It turns only when the change is 3 % or more (and at least 2 in absolute terms), and then holds for at least 60 s, so it never flickers. Shape carries the meaning; colour backs it up.
- **Spotlight.** A widget may ask for the screen's spotlight; the screen grants one at a time, at most one every 10 s.
- **Theme hooks.** Every widget has the stable class `canccu-widget--<type>` and uses the theme's colours, fonts, motion speed and intensity. The effect names below are the ones on the "Screens in motion" sheet.

## Fit rules

Every box measures itself whenever its size, its content, a font or the look changes, and runs the same steps, in order (#1088; frame [r2-01-rules-b-fit-cascade](screen-redesign/r2-01-rules-b-fit-cascade.webp)). The same rules hold on Dashboard, Pulse, a rail and the full zone.

1. **Grow.** Short content gets bigger rows (up to the type scale's title step), art and extra facts; a lone row's count reads as a stat.
2. **Scale to the floor.** Rows and type step down the type scale (#1030), never to a size in between, and never below the floor, 33 px at 1920 × 1080 (the `meta` step).
3. **Condense.** At the floor a list goes to columns, read down then across, while 4 of 5 names still fit whole; avatars and second lines drop first (they show only while the type is 44 px or more).
4. **Pages.** Then pages of what fits, at most 3, 8 s each, with page dots. Every screen of a zone shows the same page (the server's clock). A slow scroll is for feeds only; no widget is a feed yet.
5. **"+N more".** Past 3 pages, or at once for a list without pages, the last page gives its bottom row to "+N more", N being the items not shown.

Text is never cut. A nick still too wide at the floor ends in "…" (tested with a 32-character nick), and only then is it clipped, so a glow is never cut. Headings and game names shrink to their own floor and never break mid-word.

- **Box merge (Dashboard).** A list that needs more than half a column takes the whole column only over a stacked box that is empty or waiting for its source, and the run of show's two stacked boxes are always one box; a box with content is never hidden, and a long list beside it runs the steps above instead (the lead's answer 1, frame [01-rules-c-box-merge](screen-redesign/01-rules-c-box-merge.webp)).
- **The run of show** (`agenda_now`, frames [10b-pulse-run-of-show-hours](screen-redesign/10b-pulse-run-of-show-hours.webp) and [r3-10a-pulse-5-games](screen-redesign/r3-10a-pulse-5-games.webp)) is one box with two pages, Next 12 s and Hours 10 s, turned on the zone's clock, with its page named and a dot a page at its foot; Hours is the coming hours' line. Rows the box cannot hold are counted in one "+N more" line. A box under a third of the screen either way keeps Next. The coming hours left the hero's default list; in the pool, the box that takes the run of show takes them with it.
- **Playing now** draws each game as a banner card no lower than 92 px in a box and 112 px in a hero as tall as the Pulse's (1920 × 1080), sorted by players; the games that do not fit fold into the last row, "+N more games" and the players they hold (frames [r2-10b](screen-redesign/r2-10b-pulse-8-games.webp), [r2-10c](screen-redesign/r2-10c-dash-small-8-games.webp), [r2-10d](screen-redesign/r2-10d-pulse-rail-8-games.webp)). Until Screen reads the catalogue's covers, a banner's art is a tint of the theme's colours.
- **Header chips.** The header's top right carries up to 2 schedule chips beside the date and time, nearest first, turning every 8 s: food orders and quiet hours, from 30 minutes before their time until done. Short of room a chip drops its detail, then only one shows at a time, then the date gives way to that one (the time stays; the Pulse's and the Dashboard's half header at 1920 holds no chip beside both); a chip never covers the clock or pushes it off its line ([r2-style.md](screen-redesign/r2-style.md#header-schedule-chips-beside-the-date-and-time-every-screen)).

## Widgets in the screen contract

| Widget | Purpose | Data | Sizes at 20 m | Animations and triggers | Own states |
|---|---|---|---|---|---|
| `clock` | The event's time, on every layout, with the header's schedule chips (Fit rules) | Server time, event time zone; ticks on the device; the chips due (food orders, quiet hours) | Time 44 px in the header, 290 px in Ambient; date 33 px | Minute change: split-flap flip (calm and up) | Offline: keeps ticking |
| `agenda_now` | What is on now and what comes next | Public run-of-show items: title, start, end, place, delay | Title 61 px, times 55 px, place 40 px, delay badge 33 px | New item: slide in. A delay: the time flips and the badge pops (party). Item starts: rows slide up | Empty: "Nothing more today", with tomorrow's first item |
| `countdown` | Time to the next item, or to a chosen one | `target_at`, label | Digits 65 px, label 55 px | Seconds flip. At 5:00 it takes the spotlight until 0:00 (glow pulse and tracing border at lively; plus pop and ring burst at party; a steady outline at calm) | Empty when nothing is ahead; hidden, never "00:00" |
| `hot_game` | The game that is surging | Game name, cover, players, since | Name 46 px, players 55 px | Arrive: the cover fades up and the background takes the game's art. Players roll, with a trend arrow | Empty: skipped |
| `now_playing` | Who plays what right now | Games with player counts (names only if the zone allows) | Rows 40 px, counts 55 px | Counts roll; a new game slides in; rows re-sort with a slide | Stale after 2 min |
| `bracket` | A tournament's matches | Matches, teams, results | Team names 40 px, scores 55 px | A result: the score flips, the winner's row gets a shimmer sweep, the line to the next round draws | Empty before the draw: the title and the start time |
| `leaderboard` | A ranking | Rank, name, points | Rows 40 px | Points roll; a rank change slides the rows past each other, with ▲n or ▼n for 60 s | — |
| `photo` | The photo wall (seconds per photo and order are this widget's settings in Screen studio) | Image, caption, author | Caption 44 px, author 36 px | A new photo pops into the wall (scale from 0.9 with a soft edge); older ones cross-fade every dwell | Empty: skipped |
| `announcement` | A message from the crew | Title, body, level | Title 65 px, body 40 px | Slide in; an urgent one takes the spotlight (ripple) once; an emergency is a takeover, not a widget | Ends at its end time even when offline |
| `ticker` | Short lines along the bottom | Text lines | 45 px | Crawls (44 s, 30 s or 22 s a loop by level); a new line types in at lively and party. None: steps line by line | Empty: the band collapses |
| `food_status` | Where the pizza order is | State, count, target time, holder | State 55 px, time 55 px | State change: flip, then a pop (party). "Arrived": confetti burst at party, shimmer at lively | Offline: hidden (it would mislead) |
| `qr` | A link to scan, usually the hub | URL, label | Code 270 px or more, label 33 px | None; a ripple once when it first appears (lively and up) | — |
| `checkin_qr` | The rotating check-in code | URL, `rotates_at` | Code 270 px or more, label 33 px | A thin bar drains until the next rotation; the code cross-fades when it rotates | Offline: hidden, with one line saying when it is back |
| `venue_info` | Wi-Fi and venue facts | Network name, note | Name 55 px, note 33 px | None | — |
| `playlist` | Slides, images and video from the scheduler | Current item, next item | Content fills the box | Cross-fade between items; a progress bar; nothing else, so content is never competed with | Offline: plays what is cached |
| `stats` | How many are here | Members, online, in voice | Numbers 71 px, labels 33 px | Numbers roll; trend arrows nudge when they turn (lively and up); a sparkline of the last hour draws on arrival; a round figure gets a ring burst (party) | Stale: dimmed, "as of" |
| `match_called`, `winner_card`, `sting` | Moments' own templates | From the claim | Per template | Owned by Moments; Pulse only yields the box | — |
| `logo` | The event's logo | Theme | 46 px high in the header | None | Missing logo: the event's initials |
| `embed` | A sandboxed web page | URL | Fills the box | None from the platform | Offline: its last frame or skipped |

## New in this proposal

| Widget | Purpose | Data | Sizes at 20 m | Animations and triggers | Trend logic | Own states | Card background |
|---|---|---|---|---|---|---|---|
| `stats` (reworked "Right now") | How many are here | Online, in voice, checked in; the day's peak and its time | Number 71 px, label and peak 33 px | The number rolls; the arrow sits beside it on the same line and nudges when it turns; a sweep of light when a value changes (lively and up) | 10-minute averages, 3 % threshold, 60 s hold | With three numbers in a narrow box the peak line drops out. No sparkline | Plain |
| `activity_graph` | Presence, voice or games over time | One value per hour, plus the game most played that hour | Fills the box; labels 33 px; peak icons 55 px | Bars grow from the baseline 40 ms apart; the newest bar grows live | The peak label rolls on a new peak, with a ring burst at party | Settings: metric (`online`, `in_voice`, games, `messages`: counts only, from the hourly `bot.messages.counted`), window (24 h, the whole event, custom), type (bars, area, hour by day), colour by top game. Under 3 hours of data a screen skips it, and Studio's preview shows "Collecting…" | Plain |
| `top_games` | The most played games | Game, hours, previous rank, banner | Rows 40 px or more | Hours bars grow; hours roll; two rows slide past each other on a rank change | ▲n, ▼n or – against one hour ago, held 60 s; "new" for a first entry, "rising" for two moves up in an hour | Empty: skipped | The leader's art under the card's veil; a banner per row |
| `voice_rooms` | Which voice rooms are busy | Room, people | Rows 40 px, counts 55 px | Counts roll; rooms re-sort with a slide | An arrow per room | None in use: skipped | Plain |
| `next_chip` | "Next starts in", inside another box (#919) | As `countdown`: the zone's next public item | Label 55 px, digits 65 px | Never a turn of its own: drawn in its box's top corner over the box's turns. Owner of the 5-minute spotlight: pop, glow and tracing border at lively; plus a burst at party | — | Empty: not drawn. Steps aside while its box counts down to the same item; goes once the item starts, also offline | — |
| `milestone` | A live milestone: "200 online", "1,000 hours played" (#919) | Round marks over the online count and the player-hours since the statistics reset; each fired once per event | Number 151 px, label 55 px | Appears only when crossed, holding its box (a rail, by default) for 5 minutes: the number rises to its place (calm and up), then a sweep of light (lively) or a sweep and a ring burst (party) | — | Empty: skipped. Quiet (`none`): the card still, framed | Plain, framed in the accent |
| `photo_pop` | The newest photo over its box for its 10-second pop slot, then it joins the wall (#919) | Screen's photos: crew reactions in #photos and "Send to the screen" land there | Caption 44 px | Pop-in over the playlist or whatever the box plays (scale from 0.9 with a soft edge, calm and up), caption types in (lively and party) | — | Empty between pops: skipped. Quiet (`none`): the photo cuts in | The photo itself |
| `leaderboard` (live) | A tournament's standings | Rank, name, points, finalist flag | Rows 40 px or more | Points roll and their bars grow; rows slide on a rank change; finalists are framed | ▲n, ▼n per row | Before the first result: the title and the start time | The tournament's colours |
| `bracket` (live) | A tournament's matches | Matches, teams, scores, which is live | Names 40 px, scores 40 px | The live match has a frame; a result flips the score and draws the line onward | — | Before the draw: title and start | The tournament's colours |
| `tournament_progress` | Where a running bracket is: "Round 3 of 5 · 4 of 9 matches done" (#948) | The tournament's screens' read: round, rounds, matches done and in all | Text 40 px or more | A stepped bar of ten steps, lit as matches are done | — | Empty without a running bracket | The theme's |
| `finalist_cards` | The final's players as player cards (#948) | The tournament's screens' read: each finalist's card (name, the first three badges, season points, best result, photo) | Names 40 px or more | The cards in a row | — | Empty until the finalists are confirmed | The theme's |
| `player_spotlight` | The evening's player story on the player card: "3 podiums in a row", "First win ever", "Most MVPs tonight" (#950, promoted from the proposals) | The tournament's screens' read: tonight's players with a story, each card with its headline | Headline 55 px, name 55 px or more | One card at a time, dealt by the clock | — | Empty until the evening's first result | The theme's |
| `stat_highlight` | The night's best of a stat the score screens read: "Most kills tonight: 24" (#950) | The tournament's screens' read: per stat, one person's best of a session; none on a tie | The number 119 px, name 55 px | One stat at a time, dealt by the clock | — | Empty until a stat is read | The theme's |
| `rivalry` | "Kestrel vs Juno: 2–2 tonight" (#950) | The tournament's screens' read: the pair who met most tonight, the closest | Names 55 px, wins 86 px | — | — | Empty until a pair met twice | The theme's |
| `climber` | The biggest climber since the evening began: "▲5 · 9th → 4th" (#950) | The tournament's screens' read: the standings before the evening and now | The gain 86 px, name 55 px | — | ▲ in the "up" colour | Empty until someone climbed | The theme's |
| `session_recap` | The evening's latest session: podium, awards, its best stat (#950) | The tournament's screens' read | Rows 55 px, lines 43 px | — | — | Empty until a session finished | The theme's |
| `best_moments` | The evening's moments: each winner, award and best stat, beside the tournament's Moment photo (#950; clips and photos join with their own issue) | The tournament's screens' read | Headline 55 px | One moment at a time, dealt by the clock | — | Empty until a session finished | The photo |
| `match_called` | Calls two teams to their stage | Teams, stage, voice room, time left | Teams 80 px, place 55 px | Tracing border and ripple; a bell if sound is on. Owned by Moments as a cue | — | Ends when the match starts | Plain |
| `reactions` | Attendee reactions floating up the large panel's edge | Hearts, stars and a fixed set of short words, from the hub | Icons 65 px, words 33 px | Each floats up for 7 s and fades | — | At most one a second per screen; off at the none level and in a quiet scene; the crew can switch them off | — |
| Hero features | What the large panel rotates | `playlist`, `hot_game`, `bracket` or `leaderboard`, `photo`, tonight's highlight, a sponsor slot (planned), "Today in numbers" | Titles 75–92 px | A feature fades and rises in; the turn indicator (line, ring or off) fills | — | Picked by priority and freshness; a surge or a new photo jumps the queue | Each feature brings its own |

## Proposals for later

| Widget | Purpose | Data needed | Motion |
|---|---|---|---|
| `milestone` on more counts | "Longest session: 14 h", in voice, one game's players | The bot's longest sessions and per-game history | As `milestone` |
| `arrivals` | Who just checked in: "12 arrived in the last 10 minutes" | Check-in counts (no names by default) | The count rolls; a trend arrow; dots drop in |

## Data note

`top_games` reads the bot's player-hours over the event's window (#917; no banners until the games catalogue's covers). `milestone` (#919) reads the live online count and the player-hours since the statistics reset; its longest-session mark waits for the bot's sessions. `stats_history` needs the bot's history (presence, voice and play time) in the platform's database. `activity_graph` (#987) reads the bot's last week by the hour (online, in voice, chat, player-hours and each hour's top game) and draws its 24 hours, the whole event, a custom window, the area, hour by day and bars by top game from it; `top_games` also shows each game's most players at once. The widgets are designed now and show "Collecting…" until that data exists.
