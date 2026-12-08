# Issue #1030: type inventory (main at 5934608)

Every text size the screens draw today, measured in Chromium on the demo stack (`scripts/shots-local.sh --keep`), the default and Synthwave themes, with the layout guard's handed fixtures (`modules/screen/test/stack/pool-shots.mjs`, `handed.mjs`). Sizes are in the screen's unit `u` (screen.css: 1 % of the layout's short side inside the safe inset: 9.84 px at 1080, 13.12 px at 1440); a size in px is `u × 9.84` at 1920 × 1080 and `u × 13.12` at 2560 × 1440. Where a cell holds two values, the part draws at both (a line that steps down to fit, or the first row against the next). Portrait is 1080 × 1920 (`pulse_portrait`).

Views measured: Dashboard (eight live widgets; Playing now in a box and in the hero; the coming hours), Pulse (as seeded; Top games and Right now in the hero; Voice rooms in the rail), Portrait (as seeded; Right now; Top games and Voice rooms in the rail). Shot sheets: [Dashboard](sheet-dashboard.jpg), [Pulse](sheet-pulse.jpg), [Portrait](sheet-portrait.jpg).

**33 different sizes** across these views; **10–13 on any one screen**. The proposed scale has 6.

| Widget part | Layout, box | Default 1920 | Default 2560 | Synthwave 1920 | Synthwave 2560 | Default portrait | Synthwave portrait | Proposed role |
|---|---|---|---|---|---|---|---|---|
| activity_graph gridline | Dashboard online | 3 | 3 | 3 | 3 |  |  | meta |
| activity_graph hour | Dashboard online | 3 | 3 | 3 | 3 |  |  | meta |
| activity_graph title | Dashboard online | 3.4 | 3.4 | 3 | 2.3 |  |  | heading |
| agenda_now delay | Dashboard rail | 3.4 | 3.4 | 3.4 | 3.4 |  |  | row |
| agenda_now delay | Portrait rail |  |  |  |  | 3.4 | 3.7 | row |
| agenda_now delay | Pulse rail | 3.4 | 3.4 | 3.4 | 3.4 |  |  | row |
| agenda_now name | Dashboard rail | 4 / 6.2 | 4 / 6.2 | 4 / 6.2 | 4 / 6.2 |  |  | title (now) / row (next) |
| agenda_now name | Portrait rail |  |  |  |  | 4 / 6.2 | 4.3 / 6.7 | title (now) / row (next) |
| agenda_now name | Pulse rail | 4 / 6.2 | 4 / 6.2 | 4 / 6.2 | 4 / 6.2 |  |  | title (now) / row (next) |
| agenda_now starts | Dashboard rail | 5.5 | 5.5 | 5.5 | 5.5 |  |  | title |
| agenda_now starts | Portrait rail |  |  |  |  | 5.5 | 5.9 | title |
| agenda_now starts | Pulse rail | 5.5 | 5.5 | 5.5 | 5.5 |  |  | title |
| agenda_now state | Dashboard rail | 3.4 | 3.4 | 3.4 | 3.4 |  |  | meta |
| agenda_now state | Portrait rail |  |  |  |  | 3.4 | 3.7 | meta |
| agenda_now state | Pulse rail | 3.4 | 3.4 | 3.4 | 3.4 |  |  | meta |
| agenda_now until | Dashboard rail | 5.5 | 5.5 | 5.5 | 5.5 |  |  | title |
| agenda_now until | Portrait rail |  |  |  |  | 5.5 | 5.9 | title |
| agenda_now until | Pulse rail | 5.5 | 5.5 | 5.5 | 5.5 |  |  | title |
| agenda_now where | Dashboard rail | 4 | 4 | 4 | 4 |  |  | row |
| agenda_now where | Portrait rail |  |  |  |  | 4 | 4.3 | row |
| agenda_now where | Pulse rail | 4 | 4 | 4 | 4 |  |  | row |
| agenda_timeline name | Dashboard hero | 2.9 | 2.9 | 2.9 | 2.9 |  |  | meta |
| agenda_timeline name | Dashboard online | 2.9 | 2.9 |  |  |  |  | meta |
| agenda_timeline name | Portrait hero |  |  |  |  | 2.9 | 2.9 | meta |
| agenda_timeline name | Pulse hero |  | 3.4 | 3.4 | 3.4 |  |  | meta |
| agenda_timeline now-pill | Portrait hero |  |  |  |  | 2.9 | 2.9 | meta |
| agenda_timeline now-pill | Pulse hero |  | 2.9 | 2.9 | 2.9 |  |  | meta |
| agenda_timeline range | Portrait hero |  |  |  |  | 2.9 | 2.9 | meta |
| agenda_timeline range | Pulse hero |  | 2.9 | 2.9 | 2.9 |  |  | meta |
| agenda_timeline starts | Dashboard hero | 2.9 | 2.9 | 2.9 | 2.9 |  |  | meta |
| agenda_timeline starts | Dashboard online | 2.9 | 2.9 |  |  |  |  | meta |
| agenda_timeline subtitle | Portrait hero |  |  |  |  | 2.9 | 2.9 | meta |
| agenda_timeline subtitle | Pulse hero |  | 2.9 | 2.9 | 2.9 |  |  | meta |
| agenda_timeline title | Dashboard hero | 3.4 | 3.4 | 3 | 2.3 |  |  | heading |
| agenda_timeline title | Dashboard online | 3.4 | 3.4 |  |  |  |  | heading |
| agenda_timeline title | Portrait hero |  |  |  |  | 3.4 | 3 | heading |
| agenda_timeline title | Pulse hero |  | 3.4 | 3 | 2.3 |  |  | heading |
| agenda_timeline where | Dashboard hero | 2.9 | 2.9 | 2.9 | 2.9 |  |  | meta |
| agenda_timeline where | Dashboard online | 2.9 | 2.9 |  |  |  |  | meta |
| clock big | Dashboard header-2 | 5.5 | 5.5 | 5.5 | 5.5 |  |  | title |
| clock big | Portrait header-2 |  |  |  |  | 7.3 | 6.9 | title |
| clock big | Pulse header-2 | 5.5 | 5.5 | 5.5 | 5.5 |  |  | title |
| clock meta | Dashboard header-2 | 3.4 | 3.4 | 3.4 | 3.4 |  |  | meta |
| clock meta | Portrait header-2 |  |  |  |  | 4.5 | 4.3 | meta |
| clock meta | Pulse header-2 | 3.4 | 3.4 | 3.4 | 3.4 |  |  | meta |
| countdown big | Dashboard hero | 8.8 | 8.8 | 7.4 / 8.8 | 7.5 / 8.8 |  |  | number (box) / display (large hero) |
| countdown big | Pulse hero | 18.2 | 18.3 |  |  |  |  | number (box) / display (large hero) |
| countdown count | Dashboard hero | 3.4 | 3.4 | 3.4 | 3.4 |  |  | meta |
| countdown count | Pulse hero | 4.3 | 4.3 |  |  |  |  | meta |
| countdown delay | Dashboard hero | 4 | 4 | 4 | 4 |  |  | row |
| countdown delay | Pulse hero | 4 | 4 |  |  |  |  | row |
| countdown headline | Dashboard hero | 4.6 | 4.6 | 3.9 / 4.6 | 3.9 / 4.6 |  |  | title (box) / number (large hero) |
| countdown headline | Pulse hero | 9.3 | 9.3 |  |  |  |  | title (box) / number (large hero) |
| countdown kicker | Pulse hero | 3.4 | 3.4 |  |  |  |  | meta |
| countdown starts | Dashboard hero | 5.5 | 5.5 | 5.5 | 5.5 |  |  | row |
| countdown starts | Pulse hero | 5.5 | 5.5 |  |  |  |  | row |
| countdown where | Dashboard hero | 4.4 | 4.4 | 4.4 | 4.4 |  |  | row |
| countdown where | Pulse hero | 4.4 | 4.4 |  |  |  |  | row |
| logo name | Dashboard header | 3.6 | 3.6 | 3.6 | 3.6 |  |  | band |
| logo name | Portrait header |  |  |  |  | 3.9 | 3.6 | band |
| logo name | Pulse header | 3.6 | 3.6 | 3.6 | 3.6 |  |  | band |
| now_playing meta | Dashboard hero | 3.4 | 3.4 | 3.4 | 4 |  |  | row |
| now_playing meta | Dashboard right_now | 3.4 | 3.4 | 3.4 | 3.4 |  |  | row |
| now_playing name | Dashboard hero | 3.7 | 3.7 | 3.7 | 4.4 |  |  | row |
| now_playing name | Dashboard right_now | 4.4 | 4.4 | 4.4 | 4.4 |  |  | row |
| now_playing title | Dashboard hero | 3.4 | 3.4 | 3 | 2.3 |  |  | heading |
| now_playing title | Dashboard right_now | 3.4 | 3.4 | 3 | 2.3 |  |  | heading |
| qr caption | Pulse venue_rail |  | 3.4 | 3.4 | 3.4 |  |  | meta |
| stats big | Dashboard right_now | 6.8 | 6.8 | 6.7 | 6.8 |  |  | number (box) / display (large hero) |
| stats big | Portrait right_now |  |  |  |  | 6.7 | 6.6 | number (box) / display (large hero) |
| stats big | Pulse hero | 14 | 14 | 14 | 14 |  |  | number (box) / display (large hero) |
| stats meta | Dashboard right_now | 3.4 | 3.4 | 3.4 | 3.4 |  |  | meta |
| stats meta | Portrait right_now |  |  |  |  | 3.4 | 3.4 | meta |
| stats meta | Pulse hero | 4 | 4 | 4 | 4 |  |  | meta |
| stats peak | Dashboard right_now | 3.4 | 3.4 | 3.4 | 3.4 |  |  | meta |
| stats peak | Portrait right_now |  |  |  |  | 3.4 | 3.4 | meta |
| stats peak | Pulse hero | 3.4 | 3.4 | 3.4 | 3.4 |  |  | meta |
| stats title | Dashboard right_now | 3.4 | 3.4 | 3 | 2.3 |  |  | heading |
| stats title | Portrait right_now |  |  |  |  | 3.4 | 3 | heading |
| stats title | Pulse hero | 3.4 | 3.4 | 3 | 2.3 |  |  | heading |
| ticker label | Dashboard ticker | 3.4 | 3.4 | 3.4 | 3.4 |  |  | meta |
| ticker label | Portrait ticker |  |  |  |  | 4.5 | 4.5 | meta |
| ticker label | Pulse ticker | 3.4 | 3.4 | 3.4 | 3.4 |  |  | meta |
| ticker run | Dashboard ticker | 4.4 | 4.4 | 4.4 | 4.4 |  |  | band (landscape) / title (portrait) |
| ticker run | Portrait ticker |  |  |  |  | 5.9 | 5.9 | band (landscape) / title (portrait) |
| ticker run | Pulse ticker | 4.4 | 4.4 | 4.4 | 4.4 |  |  | band (landscape) / title (portrait) |
| top_games meta | Dashboard top_games | 3.6 | 3.6 | 3.6 | 3.6 |  |  | row |
| top_games meta | Portrait rail |  |  |  |  | 3.6 | 3.6 | row |
| top_games meta | Pulse hero | 4 | 4 | 4 | 4 |  |  | row |
| top_games move | Dashboard top_games | 2.8 | 2.8 | 2.8 | 2.8 |  |  | meta |
| top_games move | Portrait rail |  |  |  |  | 2.8 | 2.8 | meta |
| top_games move | Pulse hero | 2.8 | 2.8 | 2.8 | 2.8 |  |  | meta |
| top_games name | Dashboard top_games | 3.6 | 3.6 | 3.6 | 3.6 |  |  | row |
| top_games name | Portrait rail |  |  |  |  | 3.6 | 3.6 | row |
| top_games name | Pulse hero | 3.6 | 3.6 | 3.6 | 3.6 |  |  | row |
| top_games rank | Dashboard top_games | 3.8 | 3.8 | 3.8 | 3.8 |  |  | row |
| top_games rank | Portrait rail |  |  |  |  | 3.8 | 3.8 | row |
| top_games rank | Pulse hero | 3.8 | 3.8 | 3.8 | 3.8 |  |  | row |
| top_games subtitle | Dashboard top_games | 2.8 | 2.8 | 2.8 | 2.8 |  |  | meta (beside the heading) |
| top_games subtitle | Portrait rail |  |  |  |  | 2.8 | 2.8 | meta (beside the heading) |
| top_games subtitle | Pulse hero | 2.8 | 2.8 | 2.8 | 2.8 |  |  | meta (beside the heading) |
| top_games tag | Pulse hero | 2.8 | 2.8 | 2.8 | 2.8 |  |  | meta (in the move column) |
| top_games title | Dashboard top_games | 3.4 | 3.4 | 3 | 2.3 |  |  | heading |
| top_games title | Portrait rail |  |  |  |  | 3.4 | 3 | heading |
| top_games title | Pulse hero | 3.4 | 3.4 | 3 | 2.3 |  |  | heading |
| venue_info meta | Portrait venue_rail |  |  |  |  | 3.7 | 3.7 | meta |
| venue_info meta | Pulse venue_rail | 3.4 | 3.4 |  |  |  |  | meta |
| venue_info name | Portrait venue_rail |  |  |  |  | 5.5 | 5.5 | title |
| venue_info name | Pulse venue_rail | 5.1 | 5.1 |  |  |  |  | title |
| venue_info state | Portrait venue_rail |  |  |  |  | 3.7 | 3.7 | meta |
| venue_info state | Pulse venue_rail | 3.4 | 3.4 |  |  |  |  | meta |
| voice_rooms meta | Dashboard voice | 3.4 | 3.4 | 3.4 | 3.4 |  |  | row |
| voice_rooms meta | Portrait rail |  |  |  |  | 4.1 | 4.1 | row |
| voice_rooms meta | Pulse rail | 4.8 | 4.8 | 4.8 | 4.8 |  |  | row |
| voice_rooms name | Dashboard voice | 4.4 | 4.4 | 4.4 | 4.4 |  |  | row |
| voice_rooms name | Portrait rail |  |  |  |  | 5.3 | 5.3 | row |
| voice_rooms name | Pulse rail | 6.2 | 6.2 | 6.2 | 6.2 |  |  | row |
| voice_rooms title | Dashboard voice | 3.4 | 3.4 | 3 | 2.3 |  |  | heading |
| voice_rooms title | Portrait rail |  |  |  |  | 3.4 | 3 | heading |
| voice_rooms title | Pulse rail | 3.4 | 3.4 | 3 | 2.3 |  |  | heading |
